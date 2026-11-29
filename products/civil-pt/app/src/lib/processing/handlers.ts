import { z } from "zod";
import type { SessionUser } from "@/lib/auth/types";
import { hasCronSecret } from "@/lib/core/cron";
import { errorCode, type Logger, logger } from "@/lib/core/logger";
import { problem } from "@/lib/core/problem";
import { toPublicSheet } from "@/lib/documents/dto";
import { authorize } from "@/lib/documents/handlers";
import type { Executor } from "./executor";
import type { ProcessingService } from "./service";

/**
 * Routes of the processing queue (docs/04-architecture.md section 6):
 *   POST /api/sheets/:id/process       reserve the sheet, queue it, start the executor
 *   GET  /api/projects/:id/sheets      the state of every sheet of a project (the 3 s poll)
 *   POST /api/internal/process-queue   the cron's door to the executor (CRON_SECRET)
 * Same shape as the other handlers: same origin for writes (403), a signed-in user (401), a
 * valid id, the service, a small JSON answer. A sheet that is not the caller's is a 404.
 */

export interface ProcessingHandlerDeps {
  processing: () => Promise<{
    service: ProcessingService;
    executor: Executor;
    mode: "inline" | "after";
  }>;
  user: (request: Request) => Promise<SessionUser | null>;
  /** Run `task` after the response is sent (`after()` in production). */
  schedule: (task: () => Promise<unknown>) => void;
  /** CRON_SECRET, or undefined when it is not configured. */
  secret: () => string | undefined;
  log: Logger;
}

async function defaultDeps(): Promise<ProcessingHandlerDeps> {
  // Imported here so tests of the handlers never load the server-only modules.
  const [{ getProcessing }, { userFromRequest }, { after }, { getEnv }] =
    await Promise.all([
      import("./context"),
      import("@/lib/auth"),
      import("next/server"),
      import("@/lib/env"),
    ]);
  return {
    processing: getProcessing,
    user: userFromRequest,
    schedule: (task) => after(task),
    secret: () => getEnv().CRON_SECRET,
    log: logger,
  };
}

const uuid = z.uuid();
const validId = (value: string) => uuid.safeParse(value).success;
const noStore = { "Cache-Control": "no-store" };

const limited = (seconds: number) =>
  problem(429, "rate_limited", { headers: { "Retry-After": String(seconds) } });

function failed(deps: ProcessingHandlerDeps, route: string, error: unknown): Response {
  deps.log.error("processing_request_failed", { route, error_code: errorCode(error) });
  return problem(500, "internal");
}

/** POST /api/sheets/:id/process */
export async function handleProcessSheet(
  request: Request,
  sheetId: string,
  overrides: Partial<ProcessingHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  if (!validId(sheetId)) return problem(404, "not_found");
  try {
    const { service, executor, mode } = await deps.processing();
    const result = await service.request({ userId: auth.user.id, sheetId });
    if (!result.ok) {
      switch (result.reason) {
        case "rate_limited":
          return limited(result.retryAfterSeconds);
        case "not_found":
          return problem(404, "not_found");
        case "scale_required":
          return problem(409, "scale_required");
        case "frozen":
          return problem(403, "account_frozen");
        case "no_balance":
          return problem(402, "no_balance", {
            extra: {
              kind: result.kind,
              trial_used_up: result.trialUsedUp,
              trial_sheets: result.trialSheets,
            },
          });
      }
    }

    // Queued (or already running): start the executor. After the response in production, or
    // here, waiting for it, in development and tests that want a finished sheet.
    if (mode === "inline") {
      await executor.drain();
    } else {
      deps.schedule(() => executor.drain());
    }

    // The answer carries the sheet as it is now, so an inline run is already `ready`.
    const current = await service.sheet({ userId: auth.user.id, sheetId });
    const sheet = current ?? result.sheet;
    const finished = sheet.status !== "queued" && sheet.status !== "processing";
    return Response.json(
      { sheet: toPublicSheet(sheet), charged: result.charged },
      { status: finished ? 200 : 202, headers: noStore },
    );
  } catch (error) {
    return failed(deps, "/api/sheets/:id/process", error);
  }
}

/** GET /api/projects/:id/sheets */
export async function handleProjectSheets(
  request: Request,
  projectId: string,
  overrides: Partial<ProcessingHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: false });
  if (!auth.ok) return auth.response;
  if (!validId(projectId)) return problem(404, "not_found");
  try {
    const { service } = await deps.processing();
    const result = await service.projectSheets({ userId: auth.user.id, projectId });
    if (result.ok) {
      return Response.json(
        { sheets: result.sheets.map(toPublicSheet) },
        { headers: noStore },
      );
    }
    return result.reason === "rate_limited"
      ? limited(result.retryAfterSeconds)
      : problem(404, "not_found");
  } catch (error) {
    return failed(deps, "/api/projects/:id/sheets", error);
  }
}

/** POST /api/internal/process-queue: the cron runs the executor (T-16: 401 without the secret). */
export async function handleProcessQueue(
  request: Request,
  overrides: Partial<ProcessingHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  if (!hasCronSecret(request, deps.secret())) return problem(401, "unauthorized");
  try {
    const { executor } = await deps.processing();
    const processed = await executor.drain();
    return Response.json({ processed }, { headers: noStore });
  } catch (error) {
    return failed(deps, "/api/internal/process-queue", error);
  }
}
