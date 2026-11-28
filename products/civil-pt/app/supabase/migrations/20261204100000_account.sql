-- Rastoplan: the sample project and erasing an account (slice S-08: US-11 and US-15).
--
-- Same model as the earlier migrations: the application reaches this only through SECURITY
-- DEFINER functions whose EXECUTE is granted to `service_role` alone, every function takes the
-- user it acts for, returns jsonb that the app validates with zod (src/lib/data/account-types.ts)
-- and takes an injectable clock `p_now`.
--
--   create_sample_project  one project marked `is_sample` with a processed sheet and its groups,
--                          and no reservation, so it costs nothing (US-11.1);
--   delete_account         erase an account and everything it owns (US-15.2);
--   customer_deleted       was this Stripe customer the one of an erased account?
--
-- The files (PDF and geometry package) are not rows: the caller stores them before
-- `create_sample_project` and removes them before `delete_account`.

-- ---------------------------------------------------------------------------------------
-- What outlives an account
-- ---------------------------------------------------------------------------------------

-- Stripe keeps sending events about a customer after we cancelled their subscription (the
-- deletion itself is an event). The customer id, without the person it belonged to, is how those
-- events are recognised and acknowledged instead of retried for three days. Internal table: RLS
-- on, no policy, no grant to the API roles.
create table public.deleted_customers (
  stripe_customer_id text primary key,
  deleted_at timestamptz not null default now()
);
alter table public.deleted_customers enable row level security;
revoke all on table public.deleted_customers from anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- The sample project (US-11)
-- ---------------------------------------------------------------------------------------

-- At most one sample project per account at a time: the profile row is locked first, so two
-- clicks (or two tabs) make one project and the second answer is the first one's ids. The
-- project is the owner's own: deleting it is the ordinary project deletion (US-11.2).
create function public.create_sample_project(
  p_user uuid, p_project uuid, p_document uuid, p_sheet uuid, p_name text, p_file_name text,
  p_path text, p_geometry_path text, p_size integer,
  p_width numeric, p_height numeric, p_scale integer,
  p_elements integer, p_styles integer, p_dominant numeric,
  p_groups jsonb, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_project public.projects;
  v_document uuid;
  v_sheet uuid;
begin
  perform 1 from public.profiles pr where pr.id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  select * into v_project from public.projects pj
   where pj.user_id = p_user and pj.is_sample
   order by pj.created_at, pj.id
   limit 1;
  if found then
    select s.document_id, s.id into v_document, v_sheet
      from public.sheets s where s.project_id = v_project.id order by s.page_no, s.id limit 1;
    return jsonb_build_object(
      'ok', true, 'created', false,
      'project_id', v_project.id, 'document_id', v_document, 'sheet_id', v_sheet
    );
  end if;

  insert into public.projects (id, user_id, name, is_sample, created_at, updated_at)
  values (p_project, p_user, p_name, true, p_now, p_now);
  insert into public.documents
    (id, project_id, user_id, storage_path, file_name, size_bytes, page_count, status,
     created_at, updated_at)
  values (p_document, p_project, p_user, p_path, p_file_name, p_size, 1, 'ready', p_now, p_now);
  insert into public.sheets
    (id, document_id, project_id, user_id, page_no, width_pt, height_pt, scale_ratio,
     scale_source, status, element_count, style_count, dominant_share, geometry_path,
     processed_at, created_at, updated_at)
  values (p_sheet, p_document, p_project, p_user, 1, p_width, p_height, p_scale,
          'detected', 'ready', p_elements, p_styles, p_dominant, p_geometry_path,
          p_now, p_now, p_now);
  insert into public.sheet_groups
    (sheet_id, user_id, style_key, kind, stroke, fill, line_width_pt, dash, element_count,
     area_m2, perimeter_m, length_m, created_at)
  select p_sheet, p_user, x.style_key, x.kind, x.stroke, x.fill, x.line_width_pt, x.dash,
         x.element_count, x.area_m2, x.perimeter_m, x.length_m, p_now
  from jsonb_to_recordset(coalesce(p_groups, '[]'::jsonb)) as x(
    style_key text, kind text, stroke text, fill text, line_width_pt numeric, dash text,
    element_count integer, area_m2 numeric, perimeter_m numeric, length_m numeric
  );
  return jsonb_build_object(
    'ok', true, 'created', true,
    'project_id', p_project, 'document_id', p_document, 'sheet_id', p_sheet
  );
end
$$;

-- ---------------------------------------------------------------------------------------
-- Erasing an account (US-15.2)
-- ---------------------------------------------------------------------------------------

-- Everything the account owns goes with its row in `auth.users` (every table references it with
-- ON DELETE CASCADE) except what the law makes us keep, which loses its owner instead:
--   purchases       fiscal retention: `user_id` becomes NULL (the Stripe reference stays);
--   trial_grants    one trial per normalised email, ever: only the hash stays, `user_id` NULL.
-- `p_audit_ref` is a keyed hash of the id, computed by the app: the audit line proves the
-- erasure happened without naming who was erased.
create function public.delete_account(
  p_user uuid, p_audit_ref text, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.profiles pr where pr.id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  insert into public.deleted_customers (stripe_customer_id, deleted_at)
  select c.stripe_customer_id, p_now
    from public.billing_customers c where c.user_id = p_user
  on conflict do nothing;

  delete from auth.users u where u.id = p_user;

  insert into public.audit_log (actor, action, target, created_at)
  values ('user', 'account_deleted', p_audit_ref, p_now);
  return jsonb_build_object('ok', true);
end
$$;

-- ---------------------------------------------------------------------------------------
-- Events that still arrive for an erased customer
-- ---------------------------------------------------------------------------------------

create function public.customer_deleted(p_customer text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'deleted',
    exists (select 1 from public.deleted_customers d where d.stripe_customer_id = p_customer)
  )
$$;

-- ---------------------------------------------------------------------------------------
-- The purchases an account can read: the account page shows the latest 20, the export (US-15.1)
-- all of them
-- ---------------------------------------------------------------------------------------

drop function public.billing_overview(uuid);
create function public.billing_overview(p_user uuid, p_limit integer default 20) returns jsonb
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
        order by p.created_at desc, p.id desc limit greatest(p_limit, 0)
      ) q
    ), '[]'::jsonb),
    'has_customer', exists (select 1 from public.billing_customers c where c.user_id = p_user)
  )
$$;

-- ---------------------------------------------------------------------------------------
-- Function privileges: service_role only
-- ---------------------------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.create_sample_project(
    uuid, uuid, uuid, uuid, text, text, text, text, integer, numeric, numeric, integer,
    integer, integer, numeric, jsonb, timestamptz
  ),
  public.delete_account(uuid, text, timestamptz),
  public.customer_deleted(text),
  public.billing_overview(uuid, integer)
  to service_role;
