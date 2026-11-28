import { describe, expect, it, vi } from "vitest";
import { scrubEvent, scrubText } from "@/lib/ops/scrub";
import { createReporter, framesOf, parseDsn } from "@/lib/ops/sentry";

const DSN = "https://abc123publickey@o4510.ingest.de.sentry.io/4511223344";

function recorder(respond: () => Promise<Response> = async () => new Response("{}")) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchStub = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return respond();
  }) as unknown as typeof fetch;
  return { calls, fetchStub };
}

const clock = (start = 1_800_000_000_000) => {
  let at = start;
  return { now: () => new Date(at), advance: (ms: number) => (at += ms) };
};

describe("Sentry reporter: no-op without a DSN (NFR operation)", () => {
  it("ops: without a DSN nothing is sent, nothing throws and the reporter says it is off", async () => {
    const { calls, fetchStub } = recorder();
    const reporter = createReporter({
      dsn: undefined,
      environment: "production",
      fetch: fetchStub,
    });
    expect(reporter.enabled).toBe(false);
    await reporter.captureException(new Error("boom"), { route: "/api/x" });
    await reporter.captureMessage("something", {});
    expect(calls).toHaveLength(0);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("ops: a DSN that is not a Sentry one (empty, http, no project, garbage) is the same no-op", async () => {
    const { fetchStub } = recorder();
    for (const dsn of [
      "",
      "not a url",
      "http://key@host.test/1",
      "https://host.test/1",
      "https://key@host.test/not-a-number",
    ]) {
      const reporter = createReporter({
        dsn,
        environment: "production",
        fetch: fetchStub,
      });
      expect(reporter.enabled, dsn).toBe(false);
      await reporter.captureException(new Error("boom"));
    }
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("parseDsn reads the EU ingestion host, the project and the public key", () => {
    expect(parseDsn(DSN)).toEqual({
      envelopeUrl: "https://o4510.ingest.de.sentry.io/api/4511223344/envelope/",
      publicKey: "abc123publickey",
    });
  });
});

describe("Sentry reporter: what it sends", () => {
  it("sends one envelope per error, to the project's ingestion URL, with the public key", async () => {
    const { calls, fetchStub } = recorder();
    const time = clock();
    const reporter = createReporter({
      dsn: DSN,
      release: "abc1234",
      environment: "production",
      fetch: fetchStub,
      now: time.now,
    });
    expect(reporter.enabled).toBe(true);
    await reporter.captureException(new TypeError("cannot read x"), {
      route: "/[locale]/app/projetos",
      error_code: "DataStoreError",
    });
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.url).toBe("https://o4510.ingest.de.sentry.io/api/4511223344/envelope/");
    expect(call?.init.method).toBe("POST");
    const headers = call?.init.headers as Record<string, string>;
    expect(headers["X-Sentry-Auth"]).toContain("sentry_key=abc123publickey");
    const [envelopeHeader, itemHeader, payload] = String(call?.init.body)
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(itemHeader).toEqual({ type: "event" });
    expect(envelopeHeader.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(payload).toMatchObject({
      level: "error",
      platform: "node",
      environment: "production",
      release: "abc1234",
      exception: { values: [{ type: "TypeError", value: "cannot read x" }] },
      tags: { route: "/[locale]/app/projetos", error_code: "DataStoreError" },
    });
    expect(payload.exception.values[0].stacktrace.frames.length).toBeGreaterThan(0);
  });

  it("T-08: a report carries no email, no name, no request, no user and no extra data", async () => {
    const { calls, fetchStub } = recorder();
    const reporter = createReporter({
      dsn: DSN,
      environment: "production",
      fetch: fetchStub,
    });
    const error = new Error(
      'Project "Rede de águas da Rua das Flores" of ana.silva@empresa.pt failed on planta-final.pdf (user 6b1f6b0e-9a4f-4f4e-8c4e-0d9c5b7a1a11, NIF 501964843)',
    );
    await reporter.captureException(error, {
      route: "/api/projects",
      email: "ana.silva@empresa.pt",
      project: "Rede de águas",
    });
    const text = String(calls[0]?.init.body);
    for (const leaked of [
      "ana.silva",
      "empresa.pt",
      "Rede de águas",
      "Rua das Flores",
      "planta-final",
      "6b1f6b0e",
      "501964843",
    ]) {
      expect(text, leaked).not.toContain(leaked);
    }
    const payload = JSON.parse(text.split("\n")[2] ?? "{}");
    expect(payload.tags).toEqual({ route: "/api/projects" });
    expect(payload.request).toBeUndefined();
    expect(payload.user).toBeUndefined();
    expect(payload.extra).toBeUndefined();
  });

  it("a captured message (a handled failure the logger saw) is scrubbed the same way", async () => {
    const { calls, fetchStub } = recorder();
    const reporter = createReporter({
      dsn: DSN,
      environment: "preview",
      fetch: fetchStub,
    });
    await reporter.captureMessage("checkout_request_failed for ana@empresa.pt", {
      route: "/api/checkout",
      error_code: "StripeError",
    });
    const payload = JSON.parse(String(calls[0]?.init.body).split("\n")[2] ?? "{}");
    expect(payload.message).toBe("checkout_request_failed for [email]");
    expect(payload.environment).toBe("preview");
  });
});

describe("Sentry reporter: it never hurts the request that raised the error", () => {
  it("a failing transport is swallowed and counted, never thrown", async () => {
    const failures: string[] = [];
    const reporter = createReporter({
      dsn: DSN,
      environment: "production",
      fetch: (async () => {
        throw new Error("network down for ana@empresa.pt");
      }) as unknown as typeof fetch,
      onFailure: (code) => failures.push(code),
    });
    await expect(reporter.captureException(new Error("boom"))).resolves.toBeUndefined();
    expect(failures).toEqual(["send_failed"]);
  });

  it("a refusal from Sentry (quota, bad key) is counted by status, not thrown", async () => {
    const failures: string[] = [];
    const { fetchStub } = recorder(async () => new Response("no", { status: 429 }));
    const reporter = createReporter({
      dsn: DSN,
      environment: "production",
      fetch: fetchStub,
      onFailure: (code) => failures.push(code),
    });
    await reporter.captureException(new Error("boom"));
    expect(failures).toEqual(["http_429"]);
  });

  it("a send that hangs is abandoned after the timeout", async () => {
    const failures: string[] = [];
    const reporter = createReporter({
      dsn: DSN,
      environment: "production",
      timeoutMs: 20,
      onFailure: (code) => failures.push(code),
      fetch: ((_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        })) as unknown as typeof fetch,
    });
    const started = Date.now();
    await reporter.captureException(new Error("boom"));
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(failures).toEqual(["send_failed"]);
  });

  it("the same error in the same minute is sent once, and a flood is capped", async () => {
    const { calls, fetchStub } = recorder();
    const time = clock();
    const reporter = createReporter({
      dsn: DSN,
      environment: "production",
      fetch: fetchStub,
      now: time.now,
      maxPerMinute: 5,
    });
    const same = (index: number) => {
      const error = new Error(`boom ${index}`);
      error.stack = "Error: boom\n    at handler (/app/src/lib/x.ts:10:5)";
      return error;
    };
    for (let index = 0; index < 20; index += 1)
      await reporter.captureException(same(index));
    expect(calls).toHaveLength(1);

    for (let index = 0; index < 20; index += 1) {
      await reporter.captureMessage(`failure ${index}`, { error_code: `E${index}` });
    }
    expect(calls).toHaveLength(5);

    time.advance(61_000);
    await reporter.captureException(same(99));
    expect(calls).toHaveLength(6);
  });
});

describe("the scrubbing itself", () => {
  it("masks emails, quoted names, file names, ids and long numbers, and keeps what helps", () => {
    expect(scrubText("DataStoreError: list_projects failed (42501)")).toBe(
      "DataStoreError: list_projects failed (42501)",
    );
    expect(scrubText('not found: "Obra 12" for a@b.pt')).toBe(
      'not found: "[name]" for [email]',
    );
    expect(scrubText("cannot open Planta Final.pdf")).toContain("[file]");
    expect(scrubText("sk_live_abcdefghijklmnop12345")).toBe("[secret]");
    expect(scrubText("x".repeat(1000)).length).toBe(300);
  });

  it("drops the source lines, variables and absolute noise from stack frames", () => {
    const event = scrubEvent({
      exception: {
        values: [
          {
            type: "Error",
            value: "boom",
            stacktrace: {
              frames: [
                {
                  filename: "/app/src/lib/a.ts",
                  function: "run",
                  lineno: 3,
                  colno: 4,
                  in_app: true,
                  context_line: "const email = 'a@b.pt'",
                  vars: { email: "a@b.pt" },
                },
              ],
            },
          },
        ],
      },
    });
    expect(event.exception?.values?.[0]?.stacktrace?.frames?.[0]).toEqual({
      filename: "/app/src/lib/a.ts",
      function: "run",
      lineno: 3,
      colno: 4,
      in_app: true,
    });
  });

  it("keeps only the tags on the allow-list, and masks a value that is not a plain code", () => {
    const event = scrubEvent({
      tags: { route: "/api/x", email: "a@b.pt", error_code: "ana@empresa.pt", check: 7 },
    });
    expect(event.tags).toEqual({ route: "/api/x", error_code: "[email]" });
  });

  it("reads a V8 stack into frames, oldest call first", () => {
    const frames = framesOf(
      "Error: x\n    at inner (/app/src/lib/b.ts:20:7)\n    at outer (/app/src/lib/a.ts:5:1)\n    at /app/src/lib/c.ts:1:1",
    );
    expect(frames.map((f) => [f.function, f.lineno])).toEqual([
      [undefined, 1],
      ["outer", 5],
      ["inner", 20],
    ]);
  });
});
