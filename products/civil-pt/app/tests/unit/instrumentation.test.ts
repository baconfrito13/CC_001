import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * SR-08 / T-10 at boot: `register()` is what Next.js runs before the first request. With a test
 * adapter in production it must throw, so the server does not start.
 */

async function boot() {
  vi.resetModules();
  const { register } = await import("@/instrumentation");
  return register();
}

describe("boot check (src/instrumentation.ts)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", "");
    for (const name of [
      "DATA_ADAPTER",
      "STORAGE_ADAPTER",
      "AUTH_ADAPTER",
      "EMAIL_ADAPTER",
      "PAYMENTS_ADAPTER",
      "WAITLIST_ADAPTER",
      "ALLOW_TEST_ADAPTERS",
      "VERCEL_ENV",
      "CRON_SECRET",
      "HASH_SALT",
    ]) {
      vi.stubEnv(name, "");
    }
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("SR-08: refuses to boot with the default test adapters in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(boot()).rejects.toThrow(
      /DATA_ADAPTER=memory.*not allowed in production/s,
    );
  });

  it("names every offending adapter, so the fix is one edit", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const error = await boot().catch((e: Error) => e);
    for (const name of [
      "DATA_ADAPTER",
      "STORAGE_ADAPTER",
      "AUTH_ADAPTER",
      "EMAIL_ADAPTER",
      "PAYMENTS_ADAPTER",
    ]) {
      expect((error as Error).message).toContain(name);
    }
  });

  it("boots in development and test with the defaults", async () => {
    for (const nodeEnv of ["development", "test"]) {
      vi.stubEnv("NODE_ENV", nodeEnv);
      await expect(boot()).resolves.toBeUndefined();
    }
  });

  it("boots a production build in CI with the explicit switch, but never on Vercel production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_TEST_ADAPTERS", "true");
    await expect(boot()).resolves.toBeUndefined();
    vi.stubEnv("VERCEL_ENV", "production");
    await expect(boot()).rejects.toThrow(/ALLOW_TEST_ADAPTERS/);
  });

  it("does nothing outside the Node.js runtime", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await expect(boot()).resolves.toBeUndefined();
  });
});

describe("error reporting at boot and per request (NFR operation)", () => {
  const DSN = "https://abc123publickey@o4510.ingest.de.sentry.io/4511223344";

  beforeEach(() => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL_ENV", "");
    for (const name of [
      "DATA_ADAPTER",
      "STORAGE_ADAPTER",
      "AUTH_ADAPTER",
      "SENTRY_DSN",
    ]) {
      vi.stubEnv(name, "");
    }
  });
  afterEach(async () => {
    const { setErrorHook } = await import("@/lib/core/logger");
    setErrorHook(null);
    (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("rastoplan.reporter")] =
      undefined; // reason: the private slot of the process-wide reporter
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("ops: without SENTRY_DSN the server boots with a reporter that does nothing", async () => {
    const calls = vi.fn();
    vi.stubGlobal("fetch", calls);
    vi.resetModules();
    const { register, onRequestError } = await import("@/instrumentation");
    await register();
    const { getReporter } = await import("@/lib/ops/install");
    expect(getReporter().enabled).toBe(false);
    await onRequestError(
      new Error("boom"),
      { path: "/x", method: "GET", headers: {} },
      {
        routerKind: "App Router",
        routePath: "/[locale]/app",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
        renderType: "dynamic",
      },
    );
    expect(calls).not.toHaveBeenCalled();
  });

  it("ops: with a DSN, an error Next.js catches is reported by route template and kind only", async () => {
    const sent: string[] = [];
    vi.stubEnv("SENTRY_DSN", DSN);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        sent.push(String(init.body));
        return new Response("{}");
      }),
    );
    vi.resetModules();
    const { register, onRequestError } = await import("@/instrumentation");
    await register();
    const error = Object.assign(new Error("failed for ana@empresa.pt"), {
      digest: "1234567890",
    });
    await onRequestError(
      error,
      {
        path: "/pt/app/projetos/6b1f6b0e?email=ana@empresa.pt",
        method: "GET",
        headers: {},
      },
      {
        routerKind: "App Router",
        routePath: "/[locale]/app/projetos/[id]",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
        renderType: "dynamic",
      },
    );
    expect(sent).toHaveLength(1);
    const text = sent[0] ?? "";
    expect(text).not.toContain("ana@");
    expect(text).not.toContain("6b1f6b0e");
    const payload = JSON.parse(text.split("\n")[2] ?? "{}");
    expect(payload.tags).toMatchObject({
      route: "/[locale]/app/projetos/[id]",
      route_type: "render",
      digest: "1234567890",
    });
  });

  it("ops: an error line the logger writes (a failure a handler answered with a 500) is reported too", async () => {
    const sent: string[] = [];
    vi.stubEnv("SENTRY_DSN", DSN);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        sent.push(String(init.body));
        return new Response("{}");
      }),
    );
    vi.resetModules();
    const { register } = await import("@/instrumentation");
    await register();
    const { createLogger } = await import("@/lib/core/logger");
    createLogger(() => {}).error("checkout_request_failed", {
      route: "/api/checkout",
      error_code: "StripeError",
    });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const payload = JSON.parse(sent[0]?.split("\n")[2] ?? "{}");
    expect(payload.message).toBe("checkout_request_failed");
    expect(payload.tags).toEqual({ route: "/api/checkout", error_code: "StripeError" });
  });
});
