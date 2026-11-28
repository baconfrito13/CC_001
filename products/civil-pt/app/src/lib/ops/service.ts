import { contact } from "@/config/site";
import { errorCode, type Logger } from "@/lib/core/logger";
import type { DataStore } from "@/lib/data/types";
import type { EmailSender } from "@/lib/email/types";
import { type AlertKind, alertEmail, evaluateAlerts } from "./alerts";

/**
 * The operator's side of the maintenance run: look at the numbers, tell the founder when one is
 * wrong, tidy the counters. It never throws into the run (the run's other steps matter more) and
 * an alert is sent at most once per kind per six hours: a problem that lasts is one email, not one
 * a minute.
 */

export interface OpsDeps {
  store: DataStore;
  email: EmailSender;
  log: Logger;
  now: () => Date;
  /** Where alerts go: the support address, which reaches the founder (HT-05). */
  to?: string;
}

const DAY_MS = 86_400_000;
/** The same alert is not sent again within this long. */
export const ALERT_REPEAT_SECONDS = 6 * 3600;
/** The counters are tidied once an hour at most. */
const PURGE_EVERY_SECONDS = 3600;

export function createOpsService(deps: OpsDeps) {
  const { store, email, log } = deps;
  const to = deps.to ?? contact.supportEmail;

  return {
    /** Evaluate the alert rules and email the ones that are new. Returns the kinds sent. */
    async checkAlerts(input: { sweptThisRun: number }): Promise<AlertKind[]> {
      const now = deps.now();
      const stats = await store.processing.stats({
        since: new Date(now.getTime() - DAY_MS),
      });
      const alerts = evaluateAlerts({
        finished: stats.finished,
        failed: stats.failed,
        sweptThisRun: input.sweptThisRun,
        oldestQueuedSeconds: stats.oldestQueuedAt
          ? Math.max(
              0,
              Math.floor((now.getTime() - stats.oldestQueuedAt.getTime()) / 1000),
            )
          : null,
      });
      const sent: AlertKind[] = [];
      for (const alert of alerts) {
        // The first alert of a kind in the window gets through; the others are the same problem.
        const hit = await store.security.rateLimitHit({
          key: `alert:${alert.kind}`,
          limit: 1,
          windowSeconds: ALERT_REPEAT_SECONDS,
          now,
        });
        if (!hit.allowed) continue;
        // Also an error line: it reaches the error tracker with the kind as its `check` tag.
        log.error("ops_alert", { check: alert.kind });
        try {
          await email.send({ to, ...alertEmail(alert) });
          sent.push(alert.kind);
        } catch (error) {
          log.error("ops_alert_email_failed", {
            check: alert.kind,
            error_code: errorCode(error),
          });
        }
      }
      return sent;
    },

    /** Forget the counters nobody can still need. Returns how many rows went. */
    async purgeCounters(): Promise<number> {
      const now = deps.now();
      const turn = await store.security.rateLimitHit({
        key: "purge-counters",
        limit: 1,
        windowSeconds: PURGE_EVERY_SECONDS,
        now,
      });
      if (!turn.allowed) return 0;
      const purged = await store.security.purgeCounters({ now });
      return purged.rateLimits + purged.attempts + purged.trialGrants;
    },
  };
}

export type OpsService = ReturnType<typeof createOpsService>;
