-- Rastoplan: reviewing a sheet (slice S-05: US-05 criteria 1 to 7).
--
-- Same model as the earlier migrations: the application reaches the review state only through
-- SECURITY DEFINER functions whose EXECUTE is granted to `service_role` alone, every function
-- takes the user it acts for (a group, sheet or trust question of somebody else is "not found"),
-- returns jsonb that the app validates with zod (src/lib/data/types.ts) and takes an injectable
-- clock `p_now`.
--
--   set_group_review  accept, reject or reset one group of a ready sheet (US-05.1, US-05.2);
--   answer_trust      record the trust question and, once per account, the activation
--                     (US-05.3, US-05.4);
--   return_sheet      give a processed sheet back to its lot when no group was confirmed
--                     (US-05.7).
--
-- The quantity of a group is never editable: only `review_state` changes, and a rejected group
-- keeps its row (the geometry is never deleted).

-- ---------------------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------------------

-- A processed sheet the customer gave back ("Esta folha não funcionou"). The sheet stays
-- `ready` (its groups are still there, all rejected) but no review action applies any more.
alter table public.sheets add column credit_returned_at timestamptz;

-- The sample project of US-11 (Should): its trust answers are recorded but never activate the
-- account (US-05.4). Only the server sets it: the owner's column grants (init migration) allow
-- inserting `id, user_id, name` and updating `name`, nothing else.
alter table public.projects add column is_sample boolean not null default false;

-- One trust question per sheet (the function checks it under the sheet's row lock; this keeps
-- it true whatever else writes to the table).
create unique index trust_checks_sheet_idx on public.trust_checks (sheet_id);

-- ---------------------------------------------------------------------------------------
-- What the browser may learn about a sheet and its groups
-- ---------------------------------------------------------------------------------------

-- Replaces the S-04 version (same name): adds the review progress and the returned mark.
create or replace function public.sheet_json(s public.sheets) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id,
    'document_id', s.document_id,
    'project_id', s.project_id,
    'page_no', s.page_no,
    'width_pt', s.width_pt,
    'height_pt', s.height_pt,
    'scale_ratio', s.scale_ratio,
    'scale_source', s.scale_source,
    'status', s.status,
    'needs_recalc', s.needs_recalc,
    'element_count', s.element_count,
    'dominant_share', s.dominant_share,
    'group_count', (select count(*) from public.sheet_groups g where g.sheet_id = s.id),
    'confirmed_count', (
      select count(*) from public.sheet_groups g
      where g.sheet_id = s.id and g.review_state = 'confirmed'),
    'credit_returned', s.credit_returned_at is not null
  )
$$;

create function public.group_json(g public.sheet_groups) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', g.id,
    'style_key', g.style_key,
    'kind', g.kind,
    'stroke', g.stroke,
    'fill', g.fill,
    'line_width_pt', g.line_width_pt,
    'dash', g.dash,
    'element_count', g.element_count,
    'area_m2', g.area_m2,
    'perimeter_m', g.perimeter_m,
    'length_m', g.length_m,
    'review_state', g.review_state
  )
$$;

-- Replaces the S-04 version: every group now carries its id (the review actions name it).
create or replace function public.list_sheet_groups(p_user uuid, p_sheet uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(
    public.group_json(g) order by g.kind, g.element_count desc, g.style_key
  ), '[]'::jsonb)
  from public.sheet_groups g
  where g.sheet_id = p_sheet and g.user_id = p_user
$$;

-- ---------------------------------------------------------------------------------------
-- Finish a run: a re-run starts the review again
-- ---------------------------------------------------------------------------------------

-- Same function as the S-04 migration with one line added: a sheet that was processed again
-- is no longer "returned" (its groups are new and pending, and it was charged again by
-- `submit_sheet`).
create or replace function public.finish_sheet(
  p_sheet uuid, p_outcome text, p_data jsonb, p_scale_ratio integer,
  p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sheet public.sheets;
  v_data jsonb := coalesce(p_data, '{}'::jsonb);
  v_ledger jsonb;
  v_reason text;
  v_state text;
begin
  if p_outcome is null
     or p_outcome not in ('ready', 'unsupported_raster', 'low_diversity', 'failed') then
    raise exception 'invalid_outcome' using errcode = '22023';
  end if;

  select * into v_sheet from public.sheets s where s.id = p_sheet for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_sheet.status <> 'processing' then
    return jsonb_build_object('ok', false, 'reason', 'not_processing');
  end if;

  if p_outcome = 'ready' then
    update public.sheets
       set status = 'ready',
           element_count = (v_data ->> 'element_count')::integer,
           style_count = (v_data ->> 'style_count')::integer,
           dominant_share = (v_data ->> 'dominant_share')::numeric,
           geometry_path = v_data ->> 'geometry_path',
           duration_ms = (v_data ->> 'duration_ms')::integer,
           processed_at = p_now,
           failure_reason = null,
           credit_returned_at = null,
           needs_recalc = scale_ratio is distinct from p_scale_ratio
     where id = p_sheet;

    -- A re-run replaces the groups: the quantities belong to the run that measured them.
    delete from public.sheet_groups g where g.sheet_id = p_sheet;
    insert into public.sheet_groups
      (sheet_id, user_id, style_key, kind, stroke, fill, line_width_pt, dash, element_count,
       area_m2, perimeter_m, length_m, created_at)
    select p_sheet, v_sheet.user_id, x.style_key, x.kind, x.stroke, x.fill, x.line_width_pt,
           x.dash, x.element_count, x.area_m2, x.perimeter_m, x.length_m, p_now
    from jsonb_to_recordset(coalesce(v_data -> 'groups', '[]'::jsonb)) as x(
      style_key text, kind text, stroke text, fill text, line_width_pt numeric, dash text,
      element_count integer, area_m2 numeric, perimeter_m numeric, length_m numeric
    );
    v_ledger := public.commit_sheet(p_sheet, p_now);
  else
    -- Nothing was measured: the previous result of a re-run (groups, package) stays where it
    -- was, but the sheet no longer claims to be ready.
    update public.sheets
       set status = p_outcome,
           element_count = coalesce((v_data ->> 'element_count')::integer, element_count),
           dominant_share = coalesce((v_data ->> 'dominant_share')::numeric, dominant_share),
           duration_ms = (v_data ->> 'duration_ms')::integer,
           failure_reason = v_data ->> 'failure_reason'
     where id = p_sheet;
    v_reason := case p_outcome
      when 'unsupported_raster' then 'raster'
      when 'low_diversity' then 'low_diversity'
      else 'failed'
    end;
    v_ledger := public.release_sheet(p_sheet, v_reason, p_now);
  end if;

  select r.state into v_state from public.sheet_reservations r where r.sheet_id = p_sheet;
  return jsonb_build_object(
    'ok', true,
    'status', p_outcome,
    'ledger', case
      when v_state = 'committed' then case when p_outcome = 'ready' then 'committed' else 'kept' end
      else 'released'
    end
  );
end
$$;

-- ---------------------------------------------------------------------------------------
-- Accept, reject or reset a group (US-05.1, US-05.2)
-- ---------------------------------------------------------------------------------------

-- Locks the sheet first (the same order as submit_sheet and finish_sheet: sheet, then the
-- rest), so a review action and a re-run of the same sheet queue behind each other. Only a
-- `ready` sheet that was not returned can be reviewed. Setting the state a group already has
-- is not a change (`changed` false): the caller records no event for it.
-- Answers the group as it is now and the sheet's progress, so the page shows "1 de 12".
create function public.set_group_review(
  p_user uuid, p_sheet uuid, p_group uuid, p_state text, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sheet public.sheets;
  v_group public.sheet_groups;
  v_previous text;
begin
  if p_state is null or p_state not in ('pending', 'confirmed', 'rejected') then
    raise exception 'invalid_review_state' using errcode = '22023';
  end if;

  select * into v_sheet from public.sheets s
  where s.id = p_sheet and s.user_id = p_user
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select * into v_group from public.sheet_groups g
  where g.id = p_group and g.sheet_id = p_sheet and g.user_id = p_user
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_sheet.status <> 'ready' or v_sheet.credit_returned_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'not_reviewable');
  end if;

  v_previous := v_group.review_state;
  if v_previous <> p_state then
    update public.sheet_groups set review_state = p_state
     where id = p_group
    returning * into v_group;
  end if;
  return jsonb_build_object(
    'ok', true,
    'changed', v_previous <> p_state,
    'previous', v_previous,
    'group', public.group_json(v_group),
    'confirmed', (select count(*) from public.sheet_groups g
                   where g.sheet_id = p_sheet and g.review_state = 'confirmed'),
    'total', (select count(*) from public.sheet_groups g where g.sheet_id = p_sheet)
  );
end
$$;

-- ---------------------------------------------------------------------------------------
-- The trust question and the activation (US-05.3, US-05.4)
-- ---------------------------------------------------------------------------------------

-- One answer per sheet. The server counts the confirmed groups itself (the browser's word is
-- not taken). The account is activated once, ever: a real (not sample) sheet, an answer "yes"
-- or "almost", and at least 3 confirmed groups; `profiles.activated_at is null` in the same
-- UPDATE makes "once per account" hold when two sheets are answered at the same time.
-- `seconds_since_upload` counts from the moment the sheet's PDF was registered.
create function public.answer_trust(
  p_user uuid, p_sheet uuid, p_answer text, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sheet public.sheets;
  v_existing text;
  v_sample boolean;
  v_confirmed integer;
  v_uploaded timestamptz;
  v_activated boolean := false;
begin
  if p_answer is null or p_answer not in ('yes', 'almost', 'no') then
    raise exception 'invalid_trust_answer' using errcode = '22023';
  end if;

  select * into v_sheet from public.sheets s
  where s.id = p_sheet and s.user_id = p_user
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_sheet.status <> 'ready' then
    return jsonb_build_object('ok', false, 'reason', 'not_ready');
  end if;

  select t.answer into v_existing from public.trust_checks t where t.sheet_id = p_sheet;
  if found then
    return jsonb_build_object('ok', false, 'reason', 'already_answered', 'answer', v_existing);
  end if;

  select p.is_sample into v_sample from public.projects p
  where p.id = v_sheet.project_id and p.user_id = p_user;
  select count(*) into v_confirmed from public.sheet_groups g
  where g.sheet_id = p_sheet and g.review_state = 'confirmed';
  select d.created_at into v_uploaded from public.documents d where d.id = v_sheet.document_id;

  insert into public.trust_checks (sheet_id, user_id, answer, is_sample, confirmed_groups, created_at)
  values (p_sheet, p_user, p_answer, coalesce(v_sample, false), v_confirmed, p_now);

  if not coalesce(v_sample, false) and p_answer in ('yes', 'almost') and v_confirmed >= 3 then
    update public.profiles set activated_at = p_now
     where id = p_user and activated_at is null;
    v_activated := found;
  end if;

  return jsonb_build_object(
    'ok', true,
    'sample', coalesce(v_sample, false),
    'confirmed_groups', v_confirmed,
    'activated', v_activated,
    'seconds_since_upload',
      greatest(0, floor(extract(epoch from (p_now - coalesce(v_uploaded, p_now))))::integer)
  );
end
$$;

create function public.get_trust_answer(p_user uuid, p_sheet uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select to_jsonb(t.answer)
  from public.trust_checks t
  where t.sheet_id = p_sheet and t.user_id = p_user
$$;

-- ---------------------------------------------------------------------------------------
-- Give the sheet back (US-05.7)
-- ---------------------------------------------------------------------------------------

-- A processed sheet in which not one group was confirmed goes back to the lot it came from
-- (`release_sheet` with reason `returned`: at most 3 per lot, atomic) and is marked, with its
-- pending groups rejected, so nothing of it can reach a quantity map. Asking again is not an
-- error (`already`). Processing the sheet again later charges it again.
create function public.return_sheet(
  p_user uuid, p_sheet uuid, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sheet public.sheets;
  v_released jsonb;
begin
  select * into v_sheet from public.sheets s
  where s.id = p_sheet and s.user_id = p_user
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_sheet.credit_returned_at is not null then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  if v_sheet.status <> 'ready' then
    return jsonb_build_object('ok', false, 'reason', 'not_ready');
  end if;
  if exists (
    select 1 from public.sheet_groups g
    where g.sheet_id = p_sheet and g.review_state = 'confirmed'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'has_confirmed');
  end if;

  v_released := public.release_sheet(p_sheet, 'returned', p_now);
  if not (v_released ->> 'ok')::boolean then
    return jsonb_build_object(
      'ok', false,
      'reason', case v_released ->> 'reason'
        when 'return_limit' then 'return_limit'
        else 'not_charged'
      end
    );
  end if;
  if (v_released ->> 'already')::boolean then
    -- Released before and never marked: there is no charge to give back.
    return jsonb_build_object('ok', false, 'reason', 'not_charged');
  end if;

  update public.sheets set credit_returned_at = p_now where id = p_sheet;
  update public.sheet_groups set review_state = 'rejected'
   where sheet_id = p_sheet and review_state = 'pending';
  return jsonb_build_object('ok', true, 'already', false);
end
$$;

-- ---------------------------------------------------------------------------------------
-- Function privileges: service_role only
-- ---------------------------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.set_group_review(uuid, uuid, uuid, text, timestamptz),
  public.answer_trust(uuid, uuid, text, timestamptz),
  public.get_trust_answer(uuid, uuid),
  public.return_sheet(uuid, uuid, timestamptz),
  public.list_sheet_groups(uuid, uuid),
  public.finish_sheet(uuid, text, jsonb, integer, timestamptz)
  to service_role;
