-- Rastoplan: the retention the privacy policy promises for the trial fingerprint (QA round 1, D-002).
--
-- `trial_grants` keeps one SHA-256 fingerprint per normalised e-mail so a trial cannot be repeated
-- (US-08 criterion 6). The policy (section 2) says it is kept "while the account exists and, if it
-- is erased, up to 12 months after the date the trial was granted". Erasing an account sets
-- `trial_grants.user_id` to NULL (`delete_account`), so the rows that may go are exactly the ones
-- with `user_id IS NULL` granted more than 12 months ago; a row of an account that still exists
-- stays for as long as the account does.
--
-- The daily maintenance already calls `purge_counters` (docs/04-architecture.md section 13), so the
-- purge is added there and its answer gains a `trial_grants` count. The signature does not change,
-- so `EXECUTE` stays with `service_role` alone.

create or replace function public.purge_counters(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_rate integer;
  v_attempts integer;
  v_trials integer;
begin
  delete from public.rate_limits r where r.window_start < p_now - interval '25 hours';
  get diagnostics v_rate = row_count;
  delete from public.auth_attempts a
   where a.updated_at < p_now - interval '24 hours'
     and (a.locked_until is null or a.locked_until < p_now);
  get diagnostics v_attempts = row_count;
  delete from public.signup_ip_daily d
   where d.day < ((p_now at time zone 'utc')::date - 1);
  delete from public.trial_grants t
   where t.user_id is null
     and t.created_at < p_now - interval '12 months';
  get diagnostics v_trials = row_count;
  return jsonb_build_object(
    'rate_limits', v_rate, 'attempts', v_attempts, 'trial_grants', v_trials);
end
$$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.purge_counters(timestamptz) to service_role;
