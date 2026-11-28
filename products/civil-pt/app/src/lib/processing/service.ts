import { errorCode, type Logger } from "@/lib/core/logger";
import type { DataStore, LotOrigin, SheetRecord } from "@/lib/data/types";
import type { Tracker } from "@/lib/events";

/**
 * Asking for a sheet to be processed (US-04 criterion 5, US-08 criteria 5 to 7), independent of
 * HTTP. The ledger and the queue change together inside the store (`processing.submit`): the
 * sheet is reserved from the balance and queued in one step, so a request that dies half way
 * cannot take a sheet and not process it. Running the sheet is the executor's job.
 */

export interface ProcessingServiceDeps {
  store: DataStore;
  events: Tracker;
  log: Logger;
  now: () => Date;
  limits: {
    /** Requests to process per user per hour (docs/04-architecture.md section 6: 60). */
    requestsPerHour: number;
    /** Status reads per user per hour: the page asks every 3 seconds while something runs. */
    statusReadsPerHour: number;
    /** The sheets of the free trial: the message names the number. */
    trialSheets: number;
    /** A sheet processing for longer than this is failed by the sweep (5 minutes). */
    stuckAfterMs: number;
  };
}

const HOUR = 3600;

export type RequestResult =
  | {
      ok: true;
      sheet: SheetRecord;
      /** This request took a sheet from the balance (false: already paid for or already queued). */
      charged: boolean;
    }
  | { ok: false; reason: "not_found" | "scale_required" | "frozen" }
  | { ok: false; reason: "rate_limited"; retryAfterSeconds: number }
  | {
      ok: false;
      reason: "no_balance";
      kind: LotOrigin;
      /** The free trial is valid and spent: "you reached the trial's sheets". */
      trialUsedUp: boolean;
      trialSheets: number;
    };

export function createProcessingService(deps: ProcessingServiceDeps) {
  const { store, events, log, limits } = deps;

  async function withinLimit(key: string, limit: number): Promise<number | null> {
    const now = deps.now();
    const hit = await store.security.rateLimitHit({
      key,
      limit,
      windowSeconds: HOUR,
      now,
    });
    if (hit.allowed) return null;
    return Math.max(1, Math.ceil((hit.resetAt.getTime() - now.getTime()) / 1000));
  }

  return {
    /**
     * Reserve the sheet and queue it. Idempotent: a sheet already queued or running is neither
     * queued nor charged again (T-06), and one that was processed before is queued again for
     * free (US-08 criterion 7, which also covers recalculating after a scale change).
     */
    async request(input: { userId: string; sheetId: string }): Promise<RequestResult> {
      const retry = await withinLimit(`process:${input.userId}`, limits.requestsPerHour);
      if (retry !== null) {
        return { ok: false, reason: "rate_limited", retryAfterSeconds: retry };
      }
      const now = deps.now();
      const submitted = await store.processing.submit({ ...input, now });
      if (!submitted.ok) {
        if (submitted.reason !== "no_balance") {
          return { ok: false, reason: submitted.reason };
        }
        const quota = await store.ledger.quotaState({ userId: input.userId, now });
        events.track("quota_reached", { kind: quota.kind });
        return {
          ok: false,
          reason: "no_balance",
          kind: quota.kind,
          trialUsedUp: quota.trialUsedUp,
          trialSheets: limits.trialSheets,
        };
      }
      const sheet = await store.workspace.getSheet(input);
      if (!sheet) return { ok: false, reason: "not_found" };
      return { ok: true, sheet, charged: submitted.charged };
    },

    /** One sheet as it is now (null when it is not the user's). */
    async sheet(input: { userId: string; sheetId: string }): Promise<SheetRecord | null> {
      return store.workspace.getSheet(input);
    },

    /** The state of every sheet of a project, for the page that polls it (US-04 criterion 5). */
    async projectSheets(input: { userId: string; projectId: string }) {
      const retry = await withinLimit(
        `status:${input.userId}`,
        limits.statusReadsPerHour,
      );
      if (retry !== null) {
        return { ok: false, reason: "rate_limited", retryAfterSeconds: retry } as const;
      }
      const project = await store.workspace.getProject(input);
      if (!project) return { ok: false, reason: "not_found" } as const;
      const documents = await store.workspace.listDocuments(input);
      const sheets = documents
        .filter((document) => document.status === "ready")
        .flatMap((document) => document.sheets);
      return { ok: true, sheets } as const;
    },

    /**
     * Maintenance (the cron, every minute): fail the sheets that have been processing for too
     * long and give them back. Their executor was recycled before it could finish.
     */
    async sweepStuck(input: { limit: number }): Promise<number> {
      const now = deps.now();
      const swept = await store.processing.sweepStuck({
        before: new Date(now.getTime() - limits.stuckAfterMs),
        limit: input.limit,
        now,
      });
      for (let i = 0; i < swept; i += 1) {
        events.track("sheet_processing_failed", { reason: "stuck" });
      }
      if (swept > 0) log.warn("sheets_swept", { count: swept });
      return swept;
    },

    /** How many sheets wait or run: the cron starts the executor only when something waits. */
    async depth() {
      try {
        return await store.processing.depth();
      } catch (error) {
        log.error("queue_depth_failed", { error_code: errorCode(error) });
        throw error;
      }
    },
  };
}

export type ProcessingService = ReturnType<typeof createProcessingService>;
