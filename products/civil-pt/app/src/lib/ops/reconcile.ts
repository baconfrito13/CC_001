import { HANDLED_EVENT_TYPES } from "@/lib/billing/webhook";

/**
 * Comparing Stripe with our books (`npm run reconcile-stripe`, runbook «Reconciliar com a
 * Stripe»). The ledger of sheets is rebuilt from Stripe's events (docs/04-architecture.md
 * section 13), so reconciling means: which events of the last days did Stripe send that we never
 * handled (the webhook was down, a deploy dropped one), and handling exactly those. Handling is
 * idempotent (an event, a purchase and a lot each happen once), so replaying is safe by
 * construction; the plan only keeps the replay short and tells the operator what is missing.
 */

export interface StripeEventRef {
  id: string;
  type: string;
  /** Unix seconds. */
  created: number;
}

export interface ReconcilePlan {
  /** Events of a type this app handles, in the window. */
  considered: number;
  handled: number;
  /** Oldest first: events must be replayed in the order they happened. */
  missing: StripeEventRef[];
  missingByType: Record<string, number>;
}

const known: ReadonlySet<string> = new Set(HANDLED_EVENT_TYPES);

export function planReconciliation(
  events: readonly StripeEventRef[],
  handledIds: ReadonlySet<string>,
): ReconcilePlan {
  const considered = events.filter((event) => known.has(event.type));
  const missing = considered
    .filter((event) => !handledIds.has(event.id))
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  const missingByType: Record<string, number> = {};
  for (const event of missing) {
    missingByType[event.type] = (missingByType[event.type] ?? 0) + 1;
  }
  return {
    considered: considered.length,
    handled: considered.length - missing.length,
    missing,
    missingByType,
  };
}

export type ReplayOutcome = "handled" | "duplicate" | "ignored" | "failed";

export interface ReplayReport {
  counts: Record<ReplayOutcome, number>;
  /** Event ids that could not be applied, with a short code (never a message). */
  failures: { id: string; code: string }[];
}

/** Handle the missing events one by one, oldest first; a failure does not stop the others. */
export async function replayMissing(
  plan: ReconcilePlan,
  handle: (id: string) => Promise<"handled" | "duplicate" | "ignored">,
  errorCodeOf: (error: unknown) => string,
): Promise<ReplayReport> {
  const counts: Record<ReplayOutcome, number> = {
    handled: 0,
    duplicate: 0,
    ignored: 0,
    failed: 0,
  };
  const failures: ReplayReport["failures"] = [];
  for (const event of plan.missing) {
    try {
      counts[await handle(event.id)] += 1;
    } catch (error) {
      counts.failed += 1;
      failures.push({ id: event.id, code: errorCodeOf(error) });
    }
  }
  return { counts, failures };
}
