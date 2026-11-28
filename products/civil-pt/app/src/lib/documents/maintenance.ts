import type { BillingService } from "@/lib/billing/service";
import { hasCronSecret } from "@/lib/core/cron";
import { errorCode, type Logger, logger } from "@/lib/core/logger";
import { problem } from "@/lib/core/problem";
import type { OpsService } from "@/lib/ops/service";
import type { Executor } from "@/lib/processing/executor";
import type { ProcessingService } from "@/lib/processing/service";
import type { DocumentsService } from "./service";

/** How many dead uploads one run removes; the next run (a minute later) takes the rest. */
export const MAINTENANCE_BATCH = 200;

/** How many stuck sheets one run fails; the next run (a minute later) takes the rest. */
export const SWEEP_BATCH = 100;

/** How many subscriptions whose grace ended one run cancels; the next run takes the rest. */
export const GRACE_BATCH = 100;

export interface MaintenanceDeps {
  documents: () => Promise<DocumentsService>;
  processing: () => Promise<{ service: ProcessingService; executor: Executor }>;
  billing: () => Promise<Pick<BillingService, "expireGraces">>;
  /** The operator's checks (alerts, tidying). Optional: a run without it only does 1 to 4. */
  ops?: () => Promise<OpsService>;
  /** CRON_SECRET, or undefined when it is not configured. */
  secret: () => string | undefined;
  log: Logger;
}

async function defaultDeps(): Promise<MaintenanceDeps> {
  const [
    { getDocumentsService },
    { getProcessing },
    { getBilling },
    { getEnv },
    { getOpsService },
  ] = await Promise.all([
    import("./context"),
    import("@/lib/processing/context"),
    import("@/lib/billing/context"),
    import("@/lib/env"),
    import("@/lib/ops/context"),
  ]);
  return {
    documents: getDocumentsService,
    processing: getProcessing,
    billing: async () => (await getBilling()).service,
    ops: getOpsService,
    secret: () => getEnv().CRON_SECRET,
    log: logger,
  };
}

/**
 * GET /api/cron/maintenance (Vercel calls it every minute with `Authorization: Bearer
 * $CRON_SECRET`). Without the secret configured, or with a wrong one, it answers 401 and does
 * nothing (T-16). It is idempotent, and every step runs even when an earlier one failed:
 *   1. remove uploads that were never finalized (US-02 criterion 4);
 *   2. fail the sheets that have been processing for more than 5 minutes and give them back
 *      (US-04 criterion 5: an executor recycled before it finished must not strand a sheet);
 *   3. start the executor when sheets are waiting (an `after()` that was lost to a recycled
 *      instance never leaves a sheet queued for more than a minute);
 *   4. cancel the subscriptions whose 7-day grace after a failed payment has ended (US-08
 *      criterion 10), in our books and at Stripe;
 *   5. look at the numbers and email the founder when one is wrong (src/lib/ops/alerts.ts), at
 *      most once per problem per six hours;
 *   6. tidy the rate-limit and wrong-code counters, once an hour.
 */
export async function handleMaintenance(
  request: Request,
  overrides: Partial<MaintenanceDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  if (!hasCronSecret(request, deps.secret())) return problem(401, "unauthorized");

  let failed = false;
  const step = async <T>(
    name: string,
    fallback: T,
    work: () => Promise<T>,
  ): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      failed = true;
      deps.log.error("maintenance_failed", {
        route: "/api/cron/maintenance",
        check: name,
        error_code: errorCode(error),
      });
      return fallback;
    }
  };

  const reapedUploads = await step("uploads", 0, async () =>
    (await deps.documents()).reapAllStale({ limit: MAINTENANCE_BATCH }),
  );
  const { sweptSheets, processedSheets } = await step(
    "processing",
    { sweptSheets: 0, processedSheets: 0 },
    async () => {
      const { service, executor } = await deps.processing();
      const swept = await service.sweepStuck({ limit: SWEEP_BATCH });
      const { queued } = await service.depth();
      const processed = queued > 0 ? await executor.drain() : 0;
      return { sweptSheets: swept, processedSheets: processed };
    },
  );
  const expiredSubscriptions = await step("billing", 0, async () =>
    (await deps.billing()).expireGraces({ limit: GRACE_BATCH }),
  );
  const ops = deps.ops;
  const alerts = ops
    ? await step("alerts", [] as string[], async () =>
        (await ops()).checkAlerts({ sweptThisRun: sweptSheets }),
      )
    : [];
  const purgedCounters = ops
    ? await step("counters", 0, async () => (await ops()).purgeCounters())
    : 0;
  if (failed) return problem(500, "internal");
  return Response.json(
    {
      reapedUploads,
      sweptSheets,
      processedSheets,
      expiredSubscriptions,
      alerts,
      purgedCounters,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
