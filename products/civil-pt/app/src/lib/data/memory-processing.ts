import type { MemoryLedger } from "./memory";
import type { MemoryWorkspace } from "./memory-workspace";
import type {
  ClaimedSheet,
  FinishInput,
  FinishResult,
  ProcessingQueue,
  ProcessingStats,
  QueueDepth,
  ReleaseReason,
  SubmitSheetResult,
} from "./types";

/**
 * The in-memory processing queue: rule for rule the SQL functions of
 * supabase/migrations/20261130100000_processing_queue.sql (submit_sheet, claim_next_sheet,
 * finish_sheet, sweep_stuck_sheets, queue_depth); the contract suite proves it.
 *
 * Every method runs to completion without awaiting, so it is as atomic as its SQL transaction:
 * the sheet and the ledger change together or not at all.
 */
export class MemoryProcessing implements ProcessingQueue {
  constructor(
    private readonly workspace: MemoryWorkspace,
    private readonly ledger: MemoryLedger,
  ) {}

  async submit(input: {
    userId: string;
    sheetId: string;
    now: Date;
  }): Promise<SubmitSheetResult> {
    const row = this.workspace.sheetRow(input.sheetId);
    if (!row || row.userId !== input.userId) return { ok: false, reason: "not_found" };
    if (row.status === "queued" || row.status === "processing") {
      return { ok: true, status: row.status, alreadyQueued: true, charged: false };
    }
    if (row.scaleRatio === null) return { ok: false, reason: "scale_required" };

    const reserved = this.ledger.reserveNow(input);
    if (!reserved.ok) return { ok: false, reason: reserved.reason };

    row.status = "queued";
    row.queuedAt = input.now;
    row.processingStartedAt = null;
    row.failureReason = null;
    return {
      ok: true,
      status: "queued",
      alreadyQueued: false,
      charged: !reserved.already,
    };
  }

  async claimNext(input: { now: Date; perUser: number }): Promise<ClaimedSheet | null> {
    const limit = Math.max(input.perUser, 1);
    const running = new Map<string, number>();
    const queued = [];
    for (const row of this.workspace.sheetRows()) {
      if (row.status === "processing") {
        running.set(row.userId, (running.get(row.userId) ?? 0) + 1);
      } else if (row.status === "queued") {
        queued.push(row);
      }
    }
    queued.sort(
      (a, b) =>
        (a.queuedAt?.getTime() ?? 0) - (b.queuedAt?.getTime() ?? 0) ||
        a.id.localeCompare(b.id),
    );
    for (const row of queued) {
      if ((running.get(row.userId) ?? 0) >= limit) continue;
      const storagePath = this.workspace.documentStoragePath(row.documentId);
      if (row.scaleRatio === null || storagePath === undefined) continue;
      row.status = "processing";
      row.processingStartedAt = input.now;
      return {
        sheetId: row.id,
        userId: row.userId,
        projectId: row.projectId,
        documentId: row.documentId,
        pageNo: row.pageNo,
        scaleRatio: row.scaleRatio,
        storagePath,
      };
    }
    return null;
  }

  async finish(input: FinishInput): Promise<FinishResult> {
    const row = this.workspace.sheetRow(input.sheetId);
    if (!row) return { ok: false, reason: "not_found" };
    if (row.status !== "processing") return { ok: false, reason: "not_processing" };
    const { result } = input;

    if (input.outcome === "ready") {
      row.status = "ready";
      row.elementCount = result.elementCount ?? null;
      row.styleCount = result.styleCount ?? null;
      row.dominantShare = result.dominantShare ?? null;
      row.geometryPath = result.geometryPath ?? null;
      row.durationMs = result.durationMs ?? null;
      row.processedAt = input.now;
      row.failureReason = null;
      row.creditReturned = false;
      row.needsRecalc = row.scaleRatio !== input.scaleRatio;
      this.workspace.replaceGroups(row.id, result.groups ?? []);
      this.ledger.commitNow({ sheetId: row.id, now: input.now });
    } else {
      // Nothing was measured: an earlier result (groups, package) stays, the status does not.
      row.status = input.outcome;
      row.elementCount = result.elementCount ?? row.elementCount;
      row.dominantShare = result.dominantShare ?? row.dominantShare;
      row.durationMs = result.durationMs ?? null;
      row.failureReason = result.failureReason ?? null;
      const reason: ReleaseReason =
        input.outcome === "unsupported_raster"
          ? "raster"
          : input.outcome === "low_diversity"
            ? "low_diversity"
            : "failed";
      this.ledger.releaseNow({ sheetId: row.id, reason, now: input.now });
    }

    const settled = this.ledger.reservationState(row.id);
    return {
      ok: true,
      status: input.outcome,
      ledger:
        settled === "committed"
          ? input.outcome === "ready"
            ? "committed"
            : "kept"
          : "released",
    };
  }

  async sweepStuck(input: { before: Date; limit: number; now: Date }): Promise<number> {
    const stuck = [...this.workspace.sheetRows()]
      .filter(
        (row) =>
          row.status === "processing" &&
          row.processingStartedAt !== null &&
          row.processingStartedAt < input.before,
      )
      .sort(
        (a, b) =>
          (a.processingStartedAt?.getTime() ?? 0) -
            (b.processingStartedAt?.getTime() ?? 0) || a.id.localeCompare(b.id),
      )
      .slice(0, Math.max(input.limit, 0));
    for (const row of stuck) {
      row.status = "failed";
      row.failureReason = "stuck";
      // Already committed by an earlier run, or never reserved: nothing to give back.
      this.ledger.releaseNow({ sheetId: row.id, reason: "failed", now: input.now });
    }
    return stuck.length;
  }

  async depth(): Promise<QueueDepth> {
    let queued = 0;
    let processing = 0;
    for (const row of this.workspace.sheetRows()) {
      if (row.status === "queued") queued += 1;
      else if (row.status === "processing") processing += 1;
    }
    return { queued, processing };
  }

  async stats(input: { since: Date }): Promise<ProcessingStats> {
    let finished = 0;
    let failed = 0;
    let oldestQueuedAt: Date | null = null;
    for (const row of this.workspace.sheetRows()) {
      if (row.status === "queued" && row.queuedAt) {
        if (!oldestQueuedAt || row.queuedAt < oldestQueuedAt)
          oldestQueuedAt = row.queuedAt;
      }
      const started = row.processingStartedAt;
      if (!started || started < input.since) continue;
      if (row.status === "ready" || row.status === "failed") finished += 1;
      if (row.status === "failed") failed += 1;
    }
    return { finished, failed, oldestQueuedAt };
  }
}
