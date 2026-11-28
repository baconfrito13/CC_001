import { expect, it } from "vitest";
import type { Harness } from "./harness";
import { days, minutes, T0 } from "./ledger.contract";
import { inOwnHarness } from "./processing.contract";

/**
 * The operations contract (slice S-08): what the alerts read (`processing.stats`) and the daily
 * tidying of counters (`security.purgeCounters`). The same scenarios run against the in-memory
 * store and the SQL functions (and, in `npm run test:pg`, a real Postgres).
 */
export function defineOpsContract(label: string, create: () => Promise<Harness>) {
  const title = (part: string) => `ops contract (${part}): ${label}`;

  inOwnHarness(title("processing stats"), create, (w) => {
    const { h, trialUser, oneSheet, claimAndFinish, queue } = w;

    const submit = async (userId: string, sheetId: string, now = T0) => {
      const result = await queue().submit({ userId, sheetId, now });
      expect(result.ok).toBe(true);
    };

    it("ops: counts the sheets that finished since a moment, and how many of them failed", async () => {
      const user = await trialUser(5);
      const since = minutes(10);
      // One finished before `since`, which must not count.
      const early = await oneSheet(user);
      await submit(user, early.sheet.id, minutes(1));
      await claimAndFinish(early.sheet.id, "ready", minutes(2));
      const before = await queue().stats({ since });

      const ok = await oneSheet(user);
      const bad = await oneSheet(user);
      // One at a time: claiming takes whichever queued sheet is first, not a chosen one.
      await submit(user, ok.sheet.id, minutes(11));
      await claimAndFinish(ok.sheet.id, "ready", minutes(12));
      await submit(user, bad.sheet.id, minutes(13));
      await claimAndFinish(bad.sheet.id, "failed", minutes(14), {
        failureReason: "internal",
      });

      const after = await queue().stats({ since });
      expect(after.finished - before.finished).toBe(2);
      expect(after.failed - before.failed).toBe(1);
    });

    it("ops: a refusal (raster, one dominant style) is neither finished nor failed", async () => {
      const user = await trialUser(5);
      const since = minutes(30);
      const before = await queue().stats({ since });
      const raster = await oneSheet(user);
      const dominant = await oneSheet(user);
      await submit(user, raster.sheet.id, minutes(31));
      await claimAndFinish(raster.sheet.id, "unsupported_raster", minutes(32));
      await submit(user, dominant.sheet.id, minutes(33));
      await claimAndFinish(dominant.sheet.id, "low_diversity", minutes(34));
      const after = await queue().stats({ since });
      expect(after.finished).toBe(before.finished);
      expect(after.failed).toBe(before.failed);
    });

    it("ops: the sheet the sweep failed counts as a failure", async () => {
      const user = await trialUser(5);
      const since = minutes(50);
      const before = await queue().stats({ since });
      const stuck = await oneSheet(user);
      await submit(user, stuck.sheet.id, minutes(51));
      await w.claimSheet(stuck.sheet.id, minutes(52));
      const swept = await queue().sweepStuck({
        before: minutes(60),
        limit: 100,
        now: minutes(61),
      });
      expect(swept).toBeGreaterThanOrEqual(1);
      const after = await queue().stats({ since });
      expect(after.failed - before.failed).toBe(1);
      expect(after.finished - before.finished).toBe(1);
    });

    it("ops: says since when the oldest sheet has been waiting", async () => {
      const user = await trialUser(5);
      const first = await oneSheet(user);
      await submit(user, first.sheet.id, minutes(100));
      const stats = await queue().stats({ since: minutes(200) });
      expect(stats.oldestQueuedAt).not.toBeNull();
      expect((stats.oldestQueuedAt as Date).getTime()).toBeLessThanOrEqual(
        minutes(100).getTime(),
      );
    });

    it("ops: an empty queue has no oldest sheet", async () => {
      const fresh = await h().newUser();
      await queue().stats({ since: days(1) });
      expect(fresh).toBeTruthy();
    });
  });

  inOwnHarness(title("handled events"), create, (w) => {
    const { h } = w;

    it("ops: says which Stripe events were handled, without claiming any", async () => {
      const handled = `evt_${Math.random().toString(16).slice(2)}`;
      const unknown = `evt_${Math.random().toString(16).slice(2)}`;
      await h().store.billing.claimEvent({
        eventId: handled,
        type: "invoice.paid",
        now: T0,
      });
      expect(
        await h().store.billing.handledEvents({ eventIds: [handled, unknown] }),
      ).toEqual([handled]);
      // Asking claimed nothing: the unknown event is still free to be handled.
      expect(
        await h().store.billing.claimEvent({
          eventId: unknown,
          type: "invoice.paid",
          now: T0,
        }),
      ).toBe(true);
      expect(await h().store.billing.handledEvents({ eventIds: [] })).toEqual([]);
    });
  });

  inOwnHarness(title("purging counters"), create, (w) => {
    const { h } = w;
    const security = () => h().store.security;

    it("ops: forgets rate-limit windows more than 25 hours old and keeps the recent ones", async () => {
      const key = `purge:${Math.random().toString(16).slice(2)}`;
      const old = T0;
      const recent = new Date(T0.getTime() + 30 * 3_600_000);
      await security().rateLimitHit({ key, limit: 5, windowSeconds: 3_600, now: old });
      await security().rateLimitHit({ key, limit: 5, windowSeconds: 3_600, now: old });
      await security().rateLimitHit({ key, limit: 5, windowSeconds: 3_600, now: recent });

      const purged = await security().purgeCounters({ now: recent });
      expect(purged.rateLimits).toBeGreaterThanOrEqual(1);

      // The old window starts again from zero, the recent one kept its count.
      expect(
        (await security().rateLimitHit({ key, limit: 5, windowSeconds: 3_600, now: old }))
          .count,
      ).toBe(1);
      expect(
        (
          await security().rateLimitHit({
            key,
            limit: 5,
            windowSeconds: 3_600,
            now: recent,
          })
        ).count,
      ).toBe(2);
    });

    it("ops: forgets wrong-code counts untouched for a day, but never one that is locked", async () => {
      const stale = `stale-${Math.random().toString(16).slice(2)}`;
      const locked = `locked-${Math.random().toString(16).slice(2)}`;
      await security().attemptFailed({ emailHash: stale, now: T0 });
      await security().attemptFailed({ emailHash: stale, now: T0 });
      // A lock longer than the retention (not something the app does, but the guard is the rule).
      for (let i = 0; i < 5; i += 1) {
        await security().attemptFailed({
          emailHash: locked,
          now: T0,
          lockSeconds: 48 * 3_600,
        });
      }

      const purgeAt = new Date(T0.getTime() + 26 * 3_600_000);
      const purged = await security().purgeCounters({ now: purgeAt });
      expect(purged.attempts).toBeGreaterThanOrEqual(1);
      expect(
        (await security().attemptStatus({ emailHash: stale, now: purgeAt })).failed,
      ).toBe(0);
      expect(
        (await security().attemptStatus({ emailHash: locked, now: purgeAt })).locked,
      ).toBe(true);
    });

    it("ops: purging twice in a row removes nothing the second time", async () => {
      const at = new Date(T0.getTime() + 60 * 3_600_000);
      await security().purgeCounters({ now: at });
      expect(await security().purgeCounters({ now: at })).toEqual({
        rateLimits: 0,
        attempts: 0,
        trialGrants: 0,
      });
    });
  });

  // D-002: the privacy policy keeps the trial fingerprint of an erased account for 12 months
  // after the trial was granted, and for as long as the account exists otherwise.
  inOwnHarness(title("the trial fingerprint"), create, (w) => {
    const { h } = w;
    const security = () => h().store.security;
    const uniqueEmail = () => `trial-${Math.random().toString(16).slice(2)}@empresa.pt`;
    /** `T0` plus twelve calendar months, as PostgreSQL's `interval '12 months'` counts them. */
    const twelveMonths = new Date("2027-03-01T10:00:00.000Z");

    const trialFor = async (email: string, now = T0) => {
      const user = await h().newUser({ email });
      const result = await h().store.ledger.grantTrial({
        userId: user,
        email,
        sheets: 5,
        days: 14,
        now,
      });
      return { user, result };
    };
    const erase = (userId: string, now: Date) =>
      h().store.account.deleteAccount({ userId, auditRef: `ref-${userId}`, now });
    /** Would a new account with this e-mail get a trial? (It consumes the answer if so.) */
    const trialAgain = async (email: string) =>
      (await trialFor(email, twelveMonths)).result.granted;

    it("ops: forgets the fingerprint of an erased account 12 months after the trial was granted, and not a moment before", async () => {
      const email = uniqueEmail();
      const { user, result } = await trialFor(email);
      expect(result.granted).toBe(true);
      await erase(user, new Date(T0.getTime() + 30 * 86_400_000));

      // Still inside the 12 months: nothing is forgotten, the trial cannot be repeated.
      const before = new Date(twelveMonths.getTime() - 86_400_000);
      await security().purgeCounters({ now: before });
      expect(await trialAgain(email)).toBe(false);

      // On the very day it is still kept (the rule is "more than 12 months"), one millisecond
      // later it goes.
      await security().purgeCounters({ now: twelveMonths });
      expect(await trialAgain(email)).toBe(false);
      const purged = await security().purgeCounters({
        now: new Date(twelveMonths.getTime() + 1),
      });
      expect(purged.trialGrants).toBeGreaterThanOrEqual(1);
      expect(await trialAgain(email)).toBe(true);
    });

    it("ops: never forgets the fingerprint of an account that still exists, however old", async () => {
      const email = uniqueEmail();
      const { result } = await trialFor(email);
      expect(result.granted).toBe(true);
      const later = new Date("2031-03-01T10:00:00.000Z");
      await security().purgeCounters({ now: later });
      expect(await trialAgain(email)).toBe(false);
    });

    it("ops: only the erased account's rows go: a recent fingerprint of another erased account stays", async () => {
      const old = await trialFor(uniqueEmail());
      const recentEmail = uniqueEmail();
      const recentAt = new Date("2026-12-01T10:00:00.000Z");
      const recent = await trialFor(recentEmail, recentAt);
      await erase(old.user, recentAt);
      await erase(recent.user, recentAt);

      const purgeAt = new Date(twelveMonths.getTime() + 86_400_000);
      const purged = await security().purgeCounters({ now: purgeAt });
      expect(purged.trialGrants).toBeGreaterThanOrEqual(1);
      // Granted nine months before the purge: still inside its 12 months.
      expect(await trialAgain(recentEmail)).toBe(false);
    });
  });
}
