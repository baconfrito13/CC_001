-- Rastoplan: purchases, subscriptions, refunds and disputes (slice S-07: US-08 criteria 1 to 4
-- and 8 to 13, US-12 criteria 1 to 6).
--
-- Same model as the earlier migrations: the application reaches billing only through SECURITY
-- DEFINER functions whose EXECUTE is granted to `service_role` alone, every function returns
-- jsonb that the app validates with zod (src/lib/data/billing-types.ts) and takes an injectable
-- clock `p_now` where time matters. Stripe is the source of truth for money; these functions keep
-- the part we need to answer fast and to grant sheets exactly once:
--
--   claim_event / release_event   which Stripe event ids were handled (idempotency, T-02);
--   link_customer, user_of_customer, customer_of, billing_contact
--                                 who a Stripe customer is, and where to write to them;
--   record_purchase               one purchase per Stripe payment (a replayed webhook records it
--                                 once; the lot is then granted once by `grant_lot`);
--   upsert_subscription           the subscription of an account from a Stripe snapshot;
--   subscription_payment_failed / subscription_paid / subscription_cancel / expire_graces
--                                 the status moves: active, past_due (grace of N days), canceled;
--   apply_refund                  a refund takes back the unused sheets in proportion;
--   dispute_opened / dispute_closed
--                                 a dispute freezes the account until it is closed;
--   billing_overview              what the account page shows;
--   founder_price_available       the launch price: does the account have it, or is a slot free.
--
-- Every function that changes one account takes that account's profile row lock first, like the
-- ledger functions, so concurrent webhooks of one customer queue instead of interleaving.

-- ---------------------------------------------------------------------------------------
-- Columns the webhook handlers need
-- ---------------------------------------------------------------------------------------

alter table public.purchases
  -- The charge's payment intent when `stripe_ref` is an invoice (a refund names the charge).
  add column payment_ref text,
  add column sheets integer not null default 0 check (sheets >= 0),
  -- Cumulative refunded cents, VAT included (what Stripe reports), and the sheets taken so far.
  add column refunded_minor integer not null default 0 check (refunded_minor >= 0),
  add column revoked_sheets integer not null default 0 check (revoked_sheets >= 0);
create index purchases_payment_ref_idx on public.purchases (payment_ref)
  where payment_ref is not null;

alter table public.subscriptions
  add column cancel_at_period_end boolean not null default false,
  -- The Stripe snapshot applied last: an older snapshot (events arrive out of order) is ignored.
  add column synced_at timestamptz not null default now();

-- ---------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------

create function public.subscription_json(s public.subscriptions) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', s.user_id,
    'stripe_subscription_id', s.stripe_subscription_id,
    'plan', s.plan,
    'status', s.status,
    'founder_price', s.founder_price,
    'current_period_end', s.current_period_end,
    'cancel_at_period_end', s.cancel_at_period_end,
    'grace_until', s.grace_until
  )
$$;

-- ---------------------------------------------------------------------------------------
-- Handled events
-- ---------------------------------------------------------------------------------------

create function public.claim_event(
  p_event text, p_type text, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_rows integer;
begin
  insert into public.stripe_events (id, type, received_at) values (p_event, p_type, p_now)
    on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('claimed', v_rows = 1);
end
$$;

create function public.release_event(p_event text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.stripe_events where id = p_event;
  return jsonb_build_object('ok', true);
end
$$;

-- ---------------------------------------------------------------------------------------
-- Customers and contact
-- ---------------------------------------------------------------------------------------

-- The first customer of an account stays; a customer is never two accounts (both are keys).
create function public.link_customer(p_user uuid, p_customer text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.billing_customers (user_id, stripe_customer_id) values (p_user, p_customer)
    on conflict do nothing;
  return jsonb_build_object('ok', true);
end
$$;

create function public.billing_customer_lookup(p_user uuid, p_customer text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', (select c.user_id from public.billing_customers c where c.stripe_customer_id = p_customer),
    'customer_id', (select c.stripe_customer_id from public.billing_customers c where c.user_id = p_user)
  )
$$;

create function public.billing_contact(p_user uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('email', u.email, 'locale', p.locale)
  from auth.users u join public.profiles p on p.id = u.id
  where u.id = p_user
$$;

-- ---------------------------------------------------------------------------------------
-- Purchases
-- ---------------------------------------------------------------------------------------

create function public.record_purchase(
  p_user uuid, p_kind text, p_pass_size integer, p_sheets integer, p_amount_minor integer,
  p_tax_minor integer, p_currency text, p_stripe_ref text, p_payment_ref text,
  p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.purchases (
    user_id, kind, pass_size, sheets, amount_minor, tax_minor, currency, stripe_ref,
    payment_ref, created_at
  ) values (
    p_user, p_kind, p_pass_size, p_sheets, p_amount_minor, p_tax_minor, p_currency, p_stripe_ref,
    p_payment_ref, p_now
  )
  on conflict (stripe_ref) do nothing
  returning id into v_id;
  if v_id is not null then
    return jsonb_build_object('purchase_id', v_id, 'created', true);
  end if;
  select p.id into v_id from public.purchases p where p.stripe_ref = p_stripe_ref;
  if p_payment_ref is not null then
    update public.purchases set payment_ref = p_payment_ref
      where id = v_id and payment_ref is null;
  end if;
  return jsonb_build_object('purchase_id', v_id, 'created', false);
end
$$;

-- ---------------------------------------------------------------------------------------
-- Subscriptions
-- ---------------------------------------------------------------------------------------

create function public.upsert_subscription(
  p_user uuid, p_sub text, p_plan text, p_founder boolean, p_period_end timestamptz,
  p_cancel_at_period_end boolean, p_event_at timestamptz, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_prev public.subscriptions;
  v_cur public.subscriptions;
begin
  perform 1 from public.profiles p where p.id = p_user for update;
  select * into v_prev from public.subscriptions s where s.user_id = p_user for update;

  if v_prev.user_id is not null and v_prev.stripe_subscription_id = p_sub then
    if p_event_at < v_prev.synced_at then
      return jsonb_build_object(
        'applied', false,
        'previous', public.subscription_json(v_prev),
        'current', public.subscription_json(v_prev)
      );
    end if;
    update public.subscriptions set
      plan = p_plan,
      founder_price = founder_price or p_founder,
      current_period_end = coalesce(p_period_end, current_period_end),
      cancel_at_period_end = p_cancel_at_period_end,
      synced_at = p_event_at,
      updated_at = p_now
    where user_id = p_user returning * into v_cur;
  elsif v_prev.user_id is not null then
    -- A new subscription (after a cancellation) replaces the old one: one row per account.
    update public.subscriptions set
      stripe_subscription_id = p_sub,
      plan = p_plan,
      status = 'active',
      founder_price = p_founder,
      current_period_end = p_period_end,
      cancel_at_period_end = p_cancel_at_period_end,
      grace_until = null,
      synced_at = p_event_at,
      updated_at = p_now
    where user_id = p_user returning * into v_cur;
  else
    insert into public.subscriptions (
      user_id, stripe_subscription_id, plan, status, founder_price, current_period_end,
      cancel_at_period_end, synced_at, created_at, updated_at
    ) values (
      p_user, p_sub, p_plan, 'active', p_founder, p_period_end, p_cancel_at_period_end,
      p_event_at, p_now, p_now
    ) returning * into v_cur;
  end if;

  return jsonb_build_object(
    'applied', true,
    'previous', case when v_prev.user_id is null then null
                     else public.subscription_json(v_prev) end,
    'current', public.subscription_json(v_cur)
  );
end
$$;

-- active -> past_due with a grace of N days; a failure while past due does not extend the grace.
create function public.subscription_payment_failed(
  p_user uuid, p_sub text, p_grace_days integer, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sub public.subscriptions;
begin
  perform 1 from public.profiles p where p.id = p_user for update;
  select * into v_sub from public.subscriptions s
    where s.user_id = p_user and s.stripe_subscription_id = p_sub for update;
  if v_sub.user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_sub.status = 'active' then
    update public.subscriptions set
      status = 'past_due',
      grace_until = p_now + make_interval(days => p_grace_days),
      updated_at = p_now
    where user_id = p_user returning * into v_sub;
    return jsonb_build_object(
      'ok', true, 'changed', true, 'plan', v_sub.plan, 'grace_until', v_sub.grace_until
    );
  end if;
  return jsonb_build_object(
    'ok', true, 'changed', false, 'plan', v_sub.plan, 'grace_until', v_sub.grace_until
  );
end
$$;

-- past_due -> active (the grace ends); active and canceled stay as they are.
create function public.subscription_paid(
  p_user uuid, p_sub text, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sub public.subscriptions;
begin
  perform 1 from public.profiles p where p.id = p_user for update;
  select * into v_sub from public.subscriptions s
    where s.user_id = p_user and s.stripe_subscription_id = p_sub for update;
  if v_sub.user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_sub.status = 'past_due' then
    update public.subscriptions set status = 'active', grace_until = null, updated_at = p_now
      where user_id = p_user;
    return jsonb_build_object('ok', true, 'changed', true, 'plan', v_sub.plan);
  end if;
  return jsonb_build_object('ok', true, 'changed', false, 'plan', v_sub.plan);
end
$$;

create function public.subscription_cancel(
  p_user uuid, p_sub text, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sub public.subscriptions;
begin
  perform 1 from public.profiles p where p.id = p_user for update;
  select * into v_sub from public.subscriptions s
    where s.user_id = p_user and s.stripe_subscription_id = p_sub for update;
  if v_sub.user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_sub.status <> 'canceled' then
    update public.subscriptions set status = 'canceled', grace_until = null, updated_at = p_now
      where user_id = p_user;
    return jsonb_build_object('ok', true, 'changed', true, 'plan', v_sub.plan);
  end if;
  return jsonb_build_object('ok', true, 'changed', false, 'plan', v_sub.plan);
end
$$;

-- Cancel every subscription whose grace has ended; returns them so the app can tell Stripe.
create function public.expire_graces(p_now timestamptz, p_limit integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  with due as (
    select s.user_id from public.subscriptions s
    where s.status = 'past_due' and s.grace_until is not null and s.grace_until <= p_now
    order by s.grace_until
    limit p_limit
    for update skip locked
  ),
  gone as (
    update public.subscriptions s
      set status = 'canceled', grace_until = null, updated_at = p_now
      from due where s.user_id = due.user_id
      returning s.user_id, s.stripe_subscription_id, s.plan
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', g.user_id, 'stripe_subscription_id', g.stripe_subscription_id, 'plan', g.plan
  )), '[]'::jsonb) into v_rows from gone g;
  return v_rows;
end
$$;

-- ---------------------------------------------------------------------------------------
-- Refunds and disputes
-- ---------------------------------------------------------------------------------------

-- A refund of `p_refunded` out of `p_charged` cents (cumulative, VAT included on both) takes back
-- that share of the purchase's sheets, rounded down, from the sheets still unused; a refund of
-- everything takes every unused sheet and ends the lot. Used sheets stay used and the balance
-- never goes negative (the same sums as src/lib/billing/rules.ts `refundedSheets`).
create function public.apply_refund(
  p_refs jsonb, p_charged integer, p_refunded integer, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.purchases;
  v_lot public.sheet_lots;
  v_full boolean;
  v_used integer := 0;
  v_target integer;
  v_take integer := 0;
  v_refs text[] := array(select jsonb_array_elements_text(p_refs));
begin
  if p_charged is null or p_charged <= 0 or p_refunded is null or p_refunded < 0 then
    raise exception 'invalid_amounts' using errcode = '22023';
  end if;
  select * into v_p from public.purchases p
    where p.stripe_ref = any (v_refs) or p.payment_ref = any (v_refs)
    order by p.created_at, p.id limit 1;
  if v_p.id is null then
    return jsonb_build_object('found', false);
  end if;
  if v_p.user_id is not null then
    perform 1 from public.profiles pr where pr.id = v_p.user_id for update;
  end if;
  select * into v_p from public.purchases p where p.id = v_p.id for update;

  v_full := p_refunded >= p_charged;
  select * into v_lot from public.sheet_lots l where l.purchase_id = v_p.id for update;
  if v_lot.id is not null then
    select count(*)::integer into v_used from public.sheet_reservations r
      where r.lot_id = v_lot.id and r.state in ('reserved', 'committed');
    v_target := case
      when v_full then v_p.sheets
      else floor(v_p.sheets::numeric * p_refunded / p_charged)::integer
    end;
    v_take := greatest(0, least(v_target - v_p.revoked_sheets, v_lot.sheets_total - v_used));
    update public.sheet_lots set
      sheets_total = sheets_total - v_take,
      revoked_at = case when v_full and revoked_at is null then p_now else revoked_at end
    where id = v_lot.id;
  end if;

  update public.purchases set
    refunded_minor = greatest(refunded_minor, p_refunded),
    revoked_sheets = revoked_sheets + v_take,
    status = case when v_full then 'refunded' else status end
  where id = v_p.id returning * into v_p;

  return jsonb_build_object(
    'found', true, 'user_id', v_p.user_id, 'kind', v_p.kind, 'status', v_p.status,
    'revoked', v_take, 'kept_used', v_used
  );
end
$$;

create function public.dispute_opened(p_refs jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.purchases;
  v_refs text[] := array(select jsonb_array_elements_text(p_refs));
begin
  select * into v_p from public.purchases p
    where p.stripe_ref = any (v_refs) or p.payment_ref = any (v_refs)
    order by p.created_at, p.id limit 1;
  if v_p.id is null then
    return jsonb_build_object('found', false);
  end if;
  if v_p.user_id is not null then
    perform 1 from public.profiles pr where pr.id = v_p.user_id for update;
  end if;
  select * into v_p from public.purchases p where p.id = v_p.id for update;
  if v_p.status <> 'refunded' then
    update public.purchases set status = 'disputed' where id = v_p.id returning * into v_p;
    if v_p.user_id is not null then
      update public.profiles set frozen = true where id = v_p.user_id;
    end if;
  end if;
  return jsonb_build_object('found', true, 'user_id', v_p.user_id, 'status', v_p.status);
end
$$;

-- Won: the purchase is paid again. Lost: refunded in full. Either way the account thaws unless
-- another dispute of the same account is still open.
create function public.dispute_closed(
  p_refs jsonb, p_won boolean, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.purchases;
  v_gross integer;
  v_refs text[] := array(select jsonb_array_elements_text(p_refs));
begin
  select * into v_p from public.purchases p
    where p.stripe_ref = any (v_refs) or p.payment_ref = any (v_refs)
    order by p.created_at, p.id limit 1;
  if v_p.id is null then
    return jsonb_build_object('found', false);
  end if;
  if v_p.user_id is not null then
    perform 1 from public.profiles pr where pr.id = v_p.user_id for update;
  end if;
  select * into v_p from public.purchases p where p.id = v_p.id for update;

  if p_won then
    if v_p.status = 'disputed' then
      update public.purchases set status = 'paid' where id = v_p.id returning * into v_p;
    end if;
  else
    v_gross := v_p.amount_minor + v_p.tax_minor;
    if v_gross > 0 then
      perform public.apply_refund(p_refs, v_gross, v_gross, p_now);
    else
      update public.purchases set status = 'refunded' where id = v_p.id;
    end if;
    select * into v_p from public.purchases p where p.id = v_p.id;
  end if;

  if v_p.user_id is not null then
    update public.profiles set frozen = exists (
      select 1 from public.purchases q where q.user_id = v_p.user_id and q.status = 'disputed'
    ) where id = v_p.user_id;
  end if;
  return jsonb_build_object('found', true, 'user_id', v_p.user_id, 'status', v_p.status);
end
$$;

-- ---------------------------------------------------------------------------------------
-- The account page
-- ---------------------------------------------------------------------------------------

create function public.billing_overview(p_user uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'subscription', (
      select public.subscription_json(s) from public.subscriptions s where s.user_id = p_user
    ),
    'purchases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'kind', q.kind, 'pass_size', q.pass_size, 'sheets', q.sheets,
        'amount_minor', q.amount_minor, 'tax_minor', q.tax_minor, 'currency', q.currency,
        'status', q.status, 'refunded_minor', q.refunded_minor, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from (
        select * from public.purchases p where p.user_id = p_user
        order by p.created_at desc, p.id desc limit 20
      ) q
    ), '[]'::jsonb),
    'has_customer', exists (select 1 from public.billing_customers c where c.user_id = p_user)
  )
$$;

-- ---------------------------------------------------------------------------------------
-- The launch price (read only)
-- ---------------------------------------------------------------------------------------

create function public.founder_price_available(p_user uuid, p_slots integer) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'available',
    exists (select 1 from public.founder_claims c where c.user_id = p_user)
      or (select count(*) from public.founder_claims) < p_slots
  )
$$;

-- ---------------------------------------------------------------------------------------
-- Function privileges: service_role only
-- ---------------------------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.claim_event(text, text, timestamptz),
  public.release_event(text),
  public.link_customer(uuid, text),
  public.billing_customer_lookup(uuid, text),
  public.billing_contact(uuid),
  public.record_purchase(uuid, text, integer, integer, integer, integer, text, text, text, timestamptz),
  public.upsert_subscription(uuid, text, text, boolean, timestamptz, boolean, timestamptz, timestamptz),
  public.subscription_payment_failed(uuid, text, integer, timestamptz),
  public.subscription_paid(uuid, text, timestamptz),
  public.subscription_cancel(uuid, text, timestamptz),
  public.expire_graces(timestamptz, integer),
  public.apply_refund(jsonb, integer, integer, timestamptz),
  public.dispute_opened(jsonb, timestamptz),
  public.dispute_closed(jsonb, boolean, timestamptz),
  public.billing_overview(uuid),
  public.founder_price_available(uuid, integer)
  to service_role;
