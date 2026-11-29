import type { Instrumentation } from "next";

/**
 * Runs once when a Next.js server instance starts, before it serves a request.
 *
 * It validates the environment at boot (docs/04-architecture.md section 9): a missing or
 * malformed variable, a test adapter in production (T-10, SR-08) or a live payment flag
 * without live keys makes `register` throw, so the process fails to start instead of serving
 * traffic in an unsafe configuration. `next build` does not trigger the production rules
 * (see `parseEnv`).
 *
 * Then it installs the error reporter (src/lib/ops): a no-op without `SENTRY_DSN`.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getEnv } = await import("./lib/env");
    const env = getEnv();
    const { installReporter } = await import("./lib/ops/install");
    installReporter({
      dsn: env.SENTRY_DSN,
      release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12),
      environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    });
  }
}

/** Errors Next.js catches while rendering or running a route: reported by route template only. */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  _request,
  context,
) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportRequestError } = await import("./lib/ops/install");
  await reportRequestError(error, {
    routePath: context.routePath,
    routeType: context.routeType,
  });
};
