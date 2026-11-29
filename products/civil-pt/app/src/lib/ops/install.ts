import { type ErrorHook, errorCode, logger, setErrorHook } from "@/lib/core/logger";
import { createReporter, DISABLED_REPORTER, type Reporter } from "./sentry";

/**
 * The process-wide error reporter. `register()` (src/instrumentation.ts) installs it once at boot
 * from the validated environment; until then, and whenever there is no `SENTRY_DSN`, it is the
 * no-op reporter. Two things feed it: the errors Next.js catches (`onRequestError`) and every
 * `error` line the logger writes (the failures handlers catch and answer with a 500 themselves).
 */

const SLOT = Symbol.for("rastoplan.reporter");
type Slot = { [SLOT]?: Reporter };

export function getReporter(): Reporter {
  return (globalThis as unknown as Slot)[SLOT] ?? DISABLED_REPORTER; // reason: private symbol slot
}

export function installReporter(options: {
  dsn: string | undefined;
  release: string | undefined;
  environment: string;
  fetch?: typeof fetch;
}): Reporter {
  const reporter = createReporter({
    ...options,
    onFailure: (code) => logger.warn("error_report_failed", { error_code: code }),
  });
  (globalThis as unknown as Slot)[SLOT] = reporter; // reason: private symbol slot
  if (!reporter.enabled) {
    setErrorHook(null);
    return reporter;
  }
  const hook: ErrorHook = (msg, fields) => {
    const tags: Record<string, string> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (typeof value === "string") tags[key] = value;
    }
    // Reporting is best effort and must not hold the request: nobody awaits it.
    void getReporter().captureMessage(msg, tags);
  };
  setErrorHook(hook);
  return reporter;
}

/** The shape of what Next.js gives `onRequestError` that the report uses (never the request). */
export interface RequestErrorContext {
  routePath?: string;
  routeType?: string;
}

/** An error Next.js caught: reported with the route's template and the error's kind, nothing else. */
export async function reportRequestError(
  error: unknown,
  context: RequestErrorContext,
): Promise<void> {
  const reporter = getReporter();
  if (!reporter.enabled) return;
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String((error as { digest: unknown }).digest) // reason: narrowed by the `in` check above
      : undefined;
  await reporter.captureException(error, {
    ...(context.routePath ? { route: context.routePath } : {}),
    ...(context.routeType ? { route_type: context.routeType } : {}),
    ...(digest ? { digest } : {}),
    error_code: errorCode(error),
  });
}
