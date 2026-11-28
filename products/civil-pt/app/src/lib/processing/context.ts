import "server-only";
import { logger } from "@/lib/core/logger";
import { getDataStore } from "@/lib/data";
import { devRoutesEnabled } from "@/lib/dev";
import { getEnv } from "@/lib/env";
import { getEvents } from "@/lib/events";
import { getPdfIsolation } from "@/lib/pdf-isolation/context";
import { getObjectStorage } from "@/lib/storage";
import { createExecutor, type Executor } from "./executor";
import { applyHold } from "./holds";
import { createProcessingService, type ProcessingService } from "./service";

export interface Processing {
  service: ProcessingService;
  executor: Executor;
  /** `inline`: the request waits for the sheet. `after`: the sheet runs after the response. */
  mode: "inline" | "after";
}

/** The processing service and executor wired to the process-wide adapters and limits. */
export async function getProcessing(): Promise<Processing> {
  const env = getEnv();
  const store = await getDataStore();
  const events = getEvents().tracker;
  const now = () => new Date();
  return {
    mode: env.PROCESSING_MODE,
    service: createProcessingService({
      store,
      events,
      log: logger,
      now,
      limits: {
        requestsPerHour: 60,
        statusReadsPerHour: 4_000,
        trialSheets: env.TRIAL_SHEETS,
        stuckAfterMs: 5 * 60_000,
      },
    }),
    executor: createExecutor({
      store,
      storage: await getObjectStorage(),
      events,
      log: logger,
      now,
      // The sheet is measured in a thread that is stopped when it runs out of time or memory
      // (SEC-03, T-04), so a hostile PDF fails its own sheet and nothing else.
      analyze: getPdfIsolation().analyze,
      limits: {
        maxElements: env.PROCESSING_MAX_ELEMENTS,
        lowDiversityShare: env.LOW_DIVERSITY_SHARE,
        budgetMs: env.PROCESSING_BUDGET_SECONDS * 1000,
      },
      ...(devRoutesEnabled(env)
        ? { beforeRun: (claimed: { sheetId: string }) => applyHold(claimed.sheetId) }
        : {}),
    }),
  };
}
