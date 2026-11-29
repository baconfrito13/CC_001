import { errorCode, type Logger } from "@/lib/core/logger";
import type { ClaimedSheet, DataStore, FinishInput } from "@/lib/data/types";
import {
  analyzeSheet,
  encodeGeometryPackage,
  gzipPackage,
  type SheetAnalysis,
} from "@/lib/engine";
import { shareBucketOf, type Tracker } from "@/lib/events";
import { objectPath } from "@/lib/storage/paths";
import type { ObjectStorage } from "@/lib/storage/types";
import { failureReasonOf, groupsOf, roundShare, styleCountOf } from "./outcome";

/**
 * The processing executor (docs/04-architecture.md section 4, ADR 0005 rule 3): takes sheets off
 * the queue, measures them with the engine and settles the ledger. It runs after the response
 * that queued the sheet (`after()`), from the minute cron, or inline in tests and development;
 * `claim_next_sheet` hands every sheet to exactly one executor.
 *
 * What happens to each result (docs/05-build.md section 5.5):
 * - `ready`:  the geometry package is stored, groups and counts are saved, the sheet is charged;
 * - raster, nothing to measure, one dominant style: the sheet is refused and costs nothing;
 * - any failure: the sheet is marked failed and costs nothing, with the cause recorded.
 * Failures and refusals of a sheet that an earlier run already charged keep that charge (the
 * ledger answers `kept`), so a re-run can never take a sheet back from the customer or charge it
 * twice.
 */

/** ADR 0005: at most two sheets in memory per function instance. */
export const MAX_CONCURRENT_SHEETS = 2;
/** The architecture's "at most 3 at once per user": a soft limit applied when claiming. */
export const MAX_PROCESSING_PER_USER = 3;
/** The wall-clock budget of one sheet; the function's own limit is 300 s. */
export const SHEET_BUDGET_MS = 240_000;

export interface ExecutorDeps {
  store: DataStore;
  storage: ObjectStorage;
  events: Tracker;
  log: Logger;
  now: () => Date;
  limits: {
    maxElements: number;
    lowDiversityShare: number;
    /** The wall-clock budget of one sheet; {@link SHEET_BUDGET_MS} when absent. */
    budgetMs?: number;
  };
  /** Test seam: replaces the engine (a fake that fails or waits). */
  analyze?: (
    bytes: Uint8Array,
    options: {
      pageNo: number;
      scaleRatio: number;
      maxElements: number;
      lowDiversityShare: number;
      deadlineMs: number;
    },
  ) => Promise<SheetAnalysis>;
  /**
   * Called after a sheet is claimed and before it is read. Only test mode passes one (the e2e
   * suite holds or breaks a sheet through `/api/dev/processing`); a throw is an internal failure.
   */
  beforeRun?: (claimed: ClaimedSheet) => Promise<void>;
}

export interface DrainOptions {
  /** Stop starting new sheets after this many. */
  maxSheets?: number;
  /** Stop starting new sheets after this much time. */
  budgetMs?: number;
}

// Instances of this module are not shared between route bundles (decision 45), but the memory
// of the process is: one counter per process keeps "two sheets at a time" true for all of them.
const SLOT = Symbol.for("rastoplan.processingSlots");
type Slots = { active: number };
type Holder = { [SLOT]?: Slots };

function slots(): Slots {
  const holder = globalThis as unknown as Holder; // reason: attaching a private symbol slot
  holder[SLOT] ??= { active: 0 };
  return holder[SLOT];
}

export function createExecutor(deps: ExecutorDeps) {
  const { store, storage, events, log } = deps;
  const analyze = deps.analyze ?? ((bytes, options) => analyzeSheet(bytes, options));

  async function settle(
    claimed: ClaimedSheet,
    input: Omit<FinishInput, "sheetId" | "now">,
  ) {
    const finished = await store.processing.finish({
      ...input,
      sheetId: claimed.sheetId,
      now: deps.now(),
    });
    if (!finished.ok) {
      // The sweep failed the sheet while this run was still going (or the sheet is gone): the
      // result is thrown away and nothing is charged.
      log.warn("sheet_result_discarded", {
        sheet_id: claimed.sheetId,
        error_code: finished.reason,
      });
      return false;
    }
    return true;
  }

  async function fail(claimed: ClaimedSheet, reason: ReturnType<typeof failureReasonOf>) {
    const stored = await settle(claimed, {
      outcome: "failed",
      scaleRatio: claimed.scaleRatio,
      result: { failureReason: reason },
    });
    if (stored) events.track("sheet_processing_failed", { reason });
  }

  /** One claimed sheet, start to end. Never throws: a failure is a result like any other. */
  async function run(claimed: ClaimedSheet): Promise<void> {
    const started = deps.now().getTime();
    const elapsed = () => Math.max(0, deps.now().getTime() - started);
    try {
      await deps.beforeRun?.(claimed);
      const bytes = await storage.get({ bucket: "uploads", path: claimed.storagePath });
      if (!bytes) {
        await fail(claimed, "storage_missing");
        return;
      }
      const analysis = await analyze(bytes, {
        pageNo: claimed.pageNo,
        scaleRatio: claimed.scaleRatio,
        maxElements: deps.limits.maxElements,
        lowDiversityShare: deps.limits.lowDiversityShare,
        deadlineMs: deps.limits.budgetMs ?? SHEET_BUDGET_MS,
      });
      const elementCount = analysis.sheet.elements.count;

      if (
        analysis.outcome === "unsupported_raster" ||
        analysis.outcome === "no_geometry"
      ) {
        const raster = analysis.outcome === "unsupported_raster";
        const stored = await settle(claimed, {
          outcome: "unsupported_raster",
          scaleRatio: claimed.scaleRatio,
          result: {
            elementCount,
            durationMs: elapsed(),
            failureReason: raster ? "raster" : "no_geometry",
          },
        });
        if (stored) {
          events.track("sheet_unsupported_raster", {
            pages: 1,
            reason: raster ? "raster" : "no_geometry",
          });
        }
        return;
      }

      const share = roundShare(analysis.dominantShare);
      if (analysis.outcome === "low_diversity") {
        const stored = await settle(claimed, {
          outcome: "low_diversity",
          scaleRatio: claimed.scaleRatio,
          result: { elementCount, dominantShare: share, durationMs: elapsed() },
        });
        if (stored) {
          events.track("sheet_low_style_diversity", {
            dominant_share: share,
            dominant_share_bucket: shareBucketOf(share),
          });
        }
        return;
      }

      // Ready: the package first (the sheet row points at it), then the row and the charge in
      // one step. A crash in between leaves an unreferenced file and a sheet the sweep fails.
      const geometryPath = objectPath({
        userId: claimed.userId,
        projectId: claimed.projectId,
        objectId: claimed.sheetId,
        kind: "geometry",
      });
      const bytesOut = await gzipPackage(
        encodeGeometryPackage(analysis.sheet, analysis.assignment),
      );
      await storage.put({
        bucket: "geometry",
        path: geometryPath,
        body: bytesOut,
        contentType: "application/octet-stream",
      });
      const groups = groupsOf(analysis);
      const durationMs = elapsed();
      const stored = await settle(claimed, {
        outcome: "ready",
        scaleRatio: claimed.scaleRatio,
        result: {
          elementCount,
          styleCount: styleCountOf(analysis),
          dominantShare: share,
          geometryPath,
          durationMs,
          groups,
        },
      });
      if (stored) {
        events.track("sheet_processed", {
          duration_ms: durationMs,
          groups: groups.length,
          elements: elementCount,
          dominant_share_bucket: shareBucketOf(share),
        });
      }
    } catch (error) {
      const reason = failureReasonOf(error);
      log.error("sheet_processing_error", {
        sheet_id: claimed.sheetId,
        error_code: errorCode(error),
      });
      try {
        await fail(claimed, reason);
      } catch (settleError) {
        // The database is down too: the sweep fails the sheet and gives it back in 5 minutes.
        log.error("sheet_failure_not_recorded", {
          sheet_id: claimed.sheetId,
          error_code: errorCode(settleError),
        });
      }
    }
  }

  return {
    run,

    /**
     * Process queued sheets until the queue is empty or a limit is hit; returns how many were
     * started. Two sheets at a time, process-wide. Safe to call from several places at once:
     * `claimNext` gives each sheet to one caller.
     */
    async drain(options: DrainOptions = {}): Promise<number> {
      const maxSheets = options.maxSheets ?? 20;
      const deadline = deps.now().getTime() + (options.budgetMs ?? 240_000);
      let started = 0;

      const worker = async () => {
        while (started < maxSheets && deps.now().getTime() < deadline) {
          const shared = slots();
          if (shared.active >= MAX_CONCURRENT_SHEETS) return;
          shared.active += 1;
          let claimed: ClaimedSheet | null;
          try {
            claimed = await store.processing.claimNext({
              now: deps.now(),
              perUser: MAX_PROCESSING_PER_USER,
            });
          } catch (error) {
            shared.active -= 1;
            log.error("queue_claim_failed", { error_code: errorCode(error) });
            return;
          }
          if (!claimed) {
            shared.active -= 1;
            return;
          }
          started += 1;
          try {
            await run(claimed);
          } finally {
            shared.active -= 1;
          }
        }
      };
      await Promise.all(Array.from({ length: MAX_CONCURRENT_SHEETS }, worker));
      return started;
    },
  };
}

export type Executor = ReturnType<typeof createExecutor>;
