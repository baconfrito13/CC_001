-- Rastoplan: the processing queue (slice S-04: US-04 criteria 4 and 5, US-08 criteria 5 to 7).
--
-- Same model as the earlier migrations: the application reaches the queue only through
-- SECURITY DEFINER functions whose EXECUTE is granted to `service_role` alone, every function
-- returns jsonb that the app validates with zod (src/lib/data/types.ts) and `p_now` is an
-- injectable clock so tests can move time.
--
-- A sheet moves  uploaded -> queued -> processing -> ready | failed | unsupported_raster |
-- low_diversity.  The ledger moves with it, inside the SAME transaction as the sheet, so a crash
-- can never leave a sheet charged and not queued, or finished and still reserved:
--   submit_sheet  reserves the sheet (idempotent: a sheet already paid for is not charged
--                 again) and queues it;
--   finish_sheet  stores the result and commits the reservation (ready) or releases it
--                 (raster, low diversity, failure);
--   sweep_stuck_sheets fails what has been processing for too long and releases it.

alter table public.sheets
  add column queued_at timestamptz,
  add column processing_started_at timestamptz;

create index sheets_queued_idx on public.sheets (queued_at, id) where status = 'queued';
create index sheets_processing_idx on public.sheets (processing_started_at)
  where status = 'processing';

-- ---------------------------------------------------------------------------------------
-- What the browser may learn about a sheet (replaces the S-03 version: same name, more fields)
-- ---------------------------------------------------------------------------------------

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
    'group_count', (select count(*) from public.sheet_groups g where g.sheet_id = s.id)
  )
$$;

-- ---------------------------------------------------------------------------------------
-- Submit: reserve the sheet and put it in the queue
-- ---------------------------------------------------------------------------------------

-- Locks the sheet first, so two requests for one sheet queue behind each other, then takes the
-- user's profile lock inside `reserve_sheet`. The order sheet -> profile -> lot/reservation is
-- the same everywhere (finish_sheet, sweep_stuck_sheets), so the locks cannot deadlock.
--
-- A sheet already queued or processing is not queued twice and not charged twice. A sheet that
-- was processed before is queued again for free: `reserve_sheet` finds its committed
-- reservation (US-08 criterion 7), which also covers recalculating after a scale change.
create function public.submit_sheet(
  p_user uuid, p_sheet uuid, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sheet public.sheets;
  v_reserved jsonb;
begin
  select * into v_sheet from public.sheets s
  where s.id = p_sheet and s.user_id = p_user
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_sheet.status in ('queued', 'processing') then
    return jsonb_build_object(
      'ok', true, 'status', v_sheet.status, 'already_queued', true, 'charged', false
    );
  end if;
  if v_sheet.scale_ratio is null then
    return jsonb_build_object('ok', false, 'reason', 'scale_required');
  end if;

  v_reserved := public.reserve_sheet(p_user, p_sheet, p_now);
  if not (v_reserved ->> 'ok')::boolean then
    return jsonb_build_object('ok', false, 'reason', v_reserved ->> 'reason');
  end if;

  update public.sheets
     set status = 'queued', queued_at = p_now, processing_started_at = null,
         failure_reason = null
   where id = p_sheet;
  return jsonb_build_object(
    'ok', true, 'status', 'queued', 'already_queued', false,
    'charged', not (v_reserved ->> 'already')::boolean
  );
end
$$;

-- ---------------------------------------------------------------------------------------
-- Claim: the executor takes the oldest queued sheet
-- ---------------------------------------------------------------------------------------

-- `for update skip locked`: two executors (the request that queued the sheet and the cron) never
-- take the same sheet. A user with `p_per_user` sheets already processing is skipped, so one
-- account cannot hold every slot (a soft limit: two claims at the same instant may both pass).
-- Returns null when there is nothing to do.
create function public.claim_next_sheet(
  p_now timestamptz default now(), p_per_user integer default 3
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_sheet public.sheets;
  v_path text;
begin
  select s.id into v_id
  from public.sheets s
  where s.status = 'queued'
    and (
      select count(*) from public.sheets p
      where p.user_id = s.user_id and p.status = 'processing'
    ) < greatest(p_per_user, 1)
  order by s.queued_at, s.id
  limit 1
  for update of s skip locked;
  if v_id is null then
    return null;
  end if;

  update public.sheets
     set status = 'processing', processing_started_at = p_now
   where id = v_id
  returning * into v_sheet;
  select d.storage_path into v_path from public.documents d where d.id = v_sheet.document_id;

  return jsonb_build_object(
    'sheet_id', v_sheet.id,
    'user_id', v_sheet.user_id,
    'project_id', v_sheet.project_id,
    'document_id', v_sheet.document_id,
    'page_no', v_sheet.page_no,
    'scale_ratio', v_sheet.scale_ratio,
    'storage_path', v_path
  );
end
$$;

-- ---------------------------------------------------------------------------------------
-- Finish: store the result and settle the ledger in one transaction
-- ---------------------------------------------------------------------------------------

-- p_outcome: ready | unsupported_raster | low_diversity | failed.
-- p_data: { element_count, style_count, dominant_share, geometry_path, duration_ms,
--           failure_reason, groups: [{ style_key, kind, stroke, fill, line_width_pt, dash,
--           element_count, area_m2, perimeter_m, length_m }] } (every member optional).
-- p_scale_ratio: the scale the run used. If the user changed it meanwhile, the sheet is ready
-- but flagged `needs_recalc`, so a stale quantity is never presented as current (US-03.3).
--
-- Answers `not_processing` when the sheet is not in `processing` any more (the sweep failed it,
-- or it was deleted): the late executor must discard what it produced and charge nothing.
-- `ledger` says what happened to the charge: committed (ready), released (nothing charged), or
-- kept (a sheet already paid for in an earlier run stays paid when a re-run fails).
create function public.finish_sheet(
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
-- Sweep: a sheet that has been processing for too long is failed and its reservation released
-- ---------------------------------------------------------------------------------------

-- The executor's function can be recycled before it finishes (the cron exists for that). Without
-- this a sheet would stay "processing" for ever and keep its sheet reserved.
create function public.sweep_stuck_sheets(
  p_before timestamptz, p_limit integer default 100, p_now timestamptz default now()
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row record;
  v_swept integer := 0;
begin
  for v_row in
    select s.id
    from public.sheets s
    where s.status = 'processing' and s.processing_started_at < p_before
    order by s.processing_started_at, s.id
    limit greatest(p_limit, 0)
    for update of s skip locked
  loop
    update public.sheets
       set status = 'failed', failure_reason = 'stuck'
     where id = v_row.id;
    -- Not reserved (cannot happen through submit_sheet) or already committed by an earlier
    -- run: nothing to give back, the sheet is failed either way.
    perform public.release_sheet(v_row.id, 'failed', p_now);
    v_swept := v_swept + 1;
  end loop;
  return jsonb_build_object('swept', v_swept);
end
$$;

-- ---------------------------------------------------------------------------------------
-- Reads: the queue's depth (to decide whether to start the executor) and a sheet's groups
-- ---------------------------------------------------------------------------------------

create function public.queue_depth() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'queued', count(*) filter (where s.status = 'queued'),
    'processing', count(*) filter (where s.status = 'processing')
  )
  from public.sheets s
  where s.status in ('queued', 'processing')
$$;

create function public.list_sheet_groups(p_user uuid, p_sheet uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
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
    ) order by g.kind, g.element_count desc, g.style_key
  ), '[]'::jsonb)
  from public.sheet_groups g
  where g.sheet_id = p_sheet and g.user_id = p_user
$$;

-- ---------------------------------------------------------------------------------------
-- The quota message (US-08 criteria 5 and 6)
-- ---------------------------------------------------------------------------------------

-- Called after `reserve_sheet` said `no_balance`. `kind` is the origin of the lot the user got
-- last (a new account's only lot is its trial) and is what `quota_reached` records.
-- `trial_used_up` tells "you reached the 5 trial sheets" (the trial is still valid and the
-- balance is zero) from "you have no sheets" (the trial expired, or something was bought).
create function public.ledger_quota_state(p_user uuid, p_now timestamptz default now())
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_lot public.sheet_lots;
begin
  select * into v_lot from public.sheet_lots l
  where l.user_id = p_user
  order by l.created_at desc, l.seq desc
  limit 1;
  if not found then
    return jsonb_build_object('kind', 'trial', 'trial_used_up', false);
  end if;
  return jsonb_build_object(
    'kind', v_lot.origin,
    'trial_used_up',
      v_lot.origin = 'trial' and v_lot.revoked_at is null and v_lot.expires_at > p_now
  );
end
$$;

-- ---------------------------------------------------------------------------------------
-- Function privileges: service_role only
-- ---------------------------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.submit_sheet(uuid, uuid, timestamptz),
  public.claim_next_sheet(timestamptz, integer),
  public.finish_sheet(uuid, text, jsonb, integer, timestamptz),
  public.sweep_stuck_sheets(timestamptz, integer, timestamptz),
  public.queue_depth(),
  public.list_sheet_groups(uuid, uuid),
  public.ledger_quota_state(uuid, timestamptz)
  to service_role;
