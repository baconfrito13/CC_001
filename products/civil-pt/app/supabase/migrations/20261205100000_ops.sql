-- Rastoplan: what the operator watches and keeps tidy (slice S-08: operations).
--
-- Same model as the earlier migrations: SECURITY DEFINER, EXECUTE for `service_role` alone, jsonb
-- answers that the app validates with zod (src/lib/data/types.ts), an injectable clock.
--
--   processing_stats  sheets processed or failed since a moment, and the oldest one waiting, for
--                     the internal alert of docs/04-architecture.md section 12;
--   purge_counters    forget the rate-limit and wrong-code counters nobody can still need
--                     (section 13: rate_limits 1 h, auth_attempts and signup_ip_daily 24 h).

-- A sheet counts when it started processing at or after `p_since`. `failed` includes the sheets
-- the sweep failed (they were processing); a raster, a blank page and a dominant style are
-- refusals, not failures, and count in neither number.
create function public.processing_stats(p_since timestamptz) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'finished', (
      select count(*) from public.sheets s
      where s.status in ('ready', 'failed') and s.processing_started_at >= p_since),
    'failed', (
      select count(*) from public.sheets s
      where s.status = 'failed' and s.processing_started_at >= p_since),
    'oldest_queued_at', (
      select min(s.queued_at) from public.sheets s where s.status = 'queued')
  )
$$;

-- The longest window a counter has is a day, so a window that started more than 25 hours ago can
-- never be hit again. A wrong-code count is forgotten a day after its last change unless the
-- email is still locked. `signup_ip_daily` keeps today and yesterday.
create function public.purge_counters(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_rate integer;
  v_attempts integer;
begin
  delete from public.rate_limits r where r.window_start < p_now - interval '25 hours';
  get diagnostics v_rate = row_count;
  delete from public.auth_attempts a
   where a.updated_at < p_now - interval '24 hours'
     and (a.locked_until is null or a.locked_until < p_now);
  get diagnostics v_attempts = row_count;
  delete from public.signup_ip_daily d
   where d.day < ((p_now at time zone 'utc')::date - 1);
  return jsonb_build_object('rate_limits', v_rate, 'attempts', v_attempts);
end
$$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.processing_stats(timestamptz),
  public.purge_counters(timestamptz)
  to service_role;
