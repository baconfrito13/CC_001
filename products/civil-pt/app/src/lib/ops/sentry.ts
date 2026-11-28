import { randomUUID } from "node:crypto";
import { type Frame, type SentryEvent, scrubEvent } from "./scrub";

/**
 * Error reports for Sentry (docs/04-architecture.md section 12), without the Sentry SDK.
 *
 * Why no `@sentry/nextjs`: the product reports server errors only (the browser reports nothing:
 * the pages hold no secrets and the people who see them are not tracked), the SDK would add dozens
 * of packages and a build plugin to do what the ingestion API does with one `fetch`, and a report
 * must be scrubbed by code we can test line by line (T-08). The envelope below is the documented
 * ingestion format, so replacing this file with the SDK later changes nothing else.
 *
 * With no `SENTRY_DSN` the reporter is a no-op: no fetch, no queue, nothing to configure. A report
 * never makes a request fail or wait: it is bounded in time, in rate and in size, and a failure to
 * send is swallowed after being counted.
 */

export interface ParsedDsn {
  /** `https://<host>/api/<project>/envelope/` */
  envelopeUrl: string;
  publicKey: string;
}

/** Null for anything that is not a Sentry DSN (`https://<key>@<host>/<project>`). */
export function parseDsn(dsn: string | undefined): ParsedDsn | null {
  if (!dsn) return null;
  let url: URL;
  try {
    url = new URL(dsn);
  } catch {
    return null;
  }
  const projectId = url.pathname.replace(/^\/+|\/+$/g, "");
  if (url.protocol !== "https:" || !url.username || !/^\d+$/.test(projectId)) return null;
  return {
    envelopeUrl: `https://${url.host}/api/${projectId}/envelope/`,
    publicKey: url.username,
  };
}

/** The frames of a V8 stack, oldest call first (the order Sentry expects). */
export function framesOf(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split("\n").slice(1)) {
    const match =
      /^\s*at (?:(.+?) \()?(?:file:\/\/)?(.*?):(\d+):(\d+)\)?$/.exec(line) ?? undefined;
    if (!match) continue;
    const [, fn, file, row, column] = match;
    const filename = (file ?? "").replace(/^.*\/(?:\.next|node_modules|src)\//, "$&");
    frames.push({
      ...(fn ? { function: fn } : {}),
      filename,
      lineno: Number(row),
      colno: Number(column),
      in_app: !filename.includes("node_modules"),
    });
  }
  return frames.reverse();
}

export interface ReporterOptions {
  dsn?: string | undefined;
  release?: string | undefined;
  environment: string;
  fetch?: typeof fetch;
  now?: () => Date;
  /** Reports per minute at most; the rest are dropped (a loop must not burn the monthly quota). */
  maxPerMinute?: number;
  /** A send that takes longer is abandoned (the request that raised it never waits more). */
  timeoutMs?: number;
  /** Called with a short code when a report could not be sent. */
  onFailure?: (code: string) => void;
}

export interface Reporter {
  readonly enabled: boolean;
  captureException(error: unknown, tags?: Record<string, string>): Promise<void>;
  captureMessage(message: string, tags?: Record<string, string>): Promise<void>;
}

const noop = async (): Promise<void> => {};
export const DISABLED_REPORTER: Reporter = {
  enabled: false,
  captureException: noop,
  captureMessage: noop,
};

export function createReporter(options: ReporterOptions): Reporter {
  const dsn = parseDsn(options.dsn);
  if (!dsn) return DISABLED_REPORTER;
  const send = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  const maxPerMinute = options.maxPerMinute ?? 30;
  const timeoutMs = options.timeoutMs ?? 2_000;
  const fail = (code: string) => {
    try {
      options.onFailure?.(code);
    } catch {
      // Reporting a failure to report must not throw either.
    }
  };

  // Fixed one-minute window, and the same report is sent once per window.
  let windowStart = 0;
  let sentInWindow = 0;
  const seen = new Set<string>();

  async function deliver(event: SentryEvent, fingerprint: string): Promise<void> {
    const at = now();
    if (at.getTime() - windowStart >= 60_000) {
      windowStart = at.getTime();
      sentInWindow = 0;
      seen.clear();
    }
    if (seen.has(fingerprint)) return;
    seen.add(fingerprint);
    if (sentInWindow >= maxPerMinute) {
      fail("rate_limited");
      return;
    }
    sentInWindow += 1;

    const id = randomUUID().replaceAll("-", "");
    const clean = scrubEvent({
      ...event,
      event_id: id,
      timestamp: at.getTime() / 1000,
      platform: "node",
      environment: options.environment,
      ...(options.release ? { release: options.release } : {}),
    });
    const body = [
      JSON.stringify({ event_id: id, sent_at: at.toISOString() }),
      JSON.stringify({ type: "event" }),
      JSON.stringify(clean),
    ].join("\n");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await send(dsn?.envelopeUrl ?? "", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-sentry-envelope",
          "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn?.publicKey}, sentry_client=rastoplan/1`,
        },
        body,
        signal: controller.signal,
      });
      if (!response.ok) fail(`http_${response.status}`);
    } catch {
      fail("send_failed");
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    enabled: true,
    async captureException(error, tags = {}) {
      const err = error instanceof Error ? error : new Error(String(error));
      const frames = framesOf(err.stack);
      const type = typeof err.name === "string" && err.name ? err.name : "Error";
      const top = frames.at(-1);
      await deliver(
        {
          level: "error",
          exception: {
            values: [
              {
                type,
                value: err.message,
                ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
              },
            ],
          },
          tags,
        },
        `${type}|${top?.filename ?? ""}|${top?.lineno ?? ""}|${tags.route ?? ""}`,
      );
    },
    async captureMessage(message, tags = {}) {
      await deliver(
        { level: "error", message, tags },
        `message|${message}|${tags.error_code ?? ""}|${tags.route ?? ""}`,
      );
    },
  };
}
