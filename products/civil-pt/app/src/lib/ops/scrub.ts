/**
 * What may leave the server in an error report (T-08, SR-09): the stack, the error's kind and a
 * few fixed tags, and nothing a person typed. This is the `beforeSend` of the reporter: it runs on
 * every event, and what it does not recognise it drops.
 *
 * Dropped whole: the request (URL, headers, cookies, body), the user, extra data, breadcrumbs and
 * every context. Kept after scrubbing: the message of the error (emails, quoted strings, file
 * names, ids and long numbers are masked), the tags on an allow-list, and the stack frames (file,
 * function and position only: never the source lines or the variables).
 */

const EMAIL = /[^\s@"'<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g;
/** A name in quotes: the shape of `Project "Rede de águas" not found`. */
const QUOTED = /(["'`“”‘’«»])((?:(?!\1).){2,200}?)\1/g;
const FILE_NAME = /[^\s/\\"']+\.(?:pdf|xlsx|xls|json|rgeo|dwg|dxf|csv|txt)\b/gi;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
/** A NIF, a card or phone number, a long code: nine digits or more in a row. */
const LONG_NUMBER = /\b\d[\d .-]{7,}\d\b/g;
/** A Stripe or Supabase key lookalike. */
const SECRET = /\b(?:sk|rk|pk|whsec|phc|sbp|eyJ)[A-Za-z0-9_.-]{12,}\b/g;

const MAX_MESSAGE = 300;

/** Mask what could identify a person, a project or a file in a free-text message. */
export function scrubText(value: string): string {
  return value
    .replace(SECRET, "[secret]")
    .replace(EMAIL, "[email]")
    .replace(FILE_NAME, "[file]")
    .replace(UUID, "[id]")
    .replace(QUOTED, "$1[name]$1")
    .replace(LONG_NUMBER, "[number]")
    .slice(0, MAX_MESSAGE);
}

/** The tags a report may carry (fixed vocabularies: routes, codes, adapters). */
export const TAG_ALLOWLIST = [
  "route",
  "route_type",
  "error_code",
  "check",
  "status",
  "adapter",
  "runtime",
  "digest",
] as const;

const allowedTags = new Set<string>(TAG_ALLOWLIST);
const SAFE_TAG_VALUE = /^[A-Za-z0-9_./[\]:-]{1,100}$/;

export interface Frame {
  filename?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
  [extra: string]: unknown;
}

export interface SentryEvent {
  event_id?: string;
  timestamp?: number | string;
  platform?: string;
  level?: string;
  release?: string;
  environment?: string;
  message?: string | { formatted?: string; message?: string };
  exception?: {
    values?: {
      type?: string;
      value?: string;
      stacktrace?: { frames?: Frame[] };
      [extra: string]: unknown;
    }[];
  };
  tags?: Record<string, unknown>;
  [extra: string]: unknown;
}

const scrubFrame = (frame: Frame): Frame => {
  const out: Frame = {};
  if (typeof frame.filename === "string") out.filename = frame.filename.slice(0, 200);
  if (typeof frame.function === "string") out.function = frame.function.slice(0, 120);
  if (typeof frame.lineno === "number") out.lineno = frame.lineno;
  if (typeof frame.colno === "number") out.colno = frame.colno;
  if (typeof frame.in_app === "boolean") out.in_app = frame.in_app;
  return out;
};

/** The event as it may be sent, or the same event with everything personal removed. */
export function scrubEvent(event: SentryEvent): SentryEvent {
  const out: SentryEvent = {};
  for (const key of [
    "event_id",
    "platform",
    "level",
    "release",
    "environment",
  ] as const) {
    if (event[key] !== undefined) out[key] = event[key];
  }
  if (event.timestamp !== undefined) out.timestamp = event.timestamp;
  if (typeof event.message === "string") out.message = scrubText(event.message);
  else if (event.message && typeof event.message === "object") {
    const text = event.message.formatted ?? event.message.message;
    if (typeof text === "string") out.message = scrubText(text);
  }
  if (event.exception?.values) {
    out.exception = {
      values: event.exception.values.map((entry) => ({
        ...(typeof entry.type === "string" ? { type: entry.type.slice(0, 100) } : {}),
        ...(typeof entry.value === "string" ? { value: scrubText(entry.value) } : {}),
        ...(entry.stacktrace?.frames
          ? { stacktrace: { frames: entry.stacktrace.frames.map(scrubFrame) } }
          : {}),
      })),
    };
  }
  const tags: Record<string, string> = {};
  for (const [key, value] of Object.entries(event.tags ?? {})) {
    if (!allowedTags.has(key) || typeof value !== "string") continue;
    tags[key] = SAFE_TAG_VALUE.test(value) ? value : scrubText(value).slice(0, 100);
  }
  if (Object.keys(tags).length > 0) out.tags = tags;
  return out;
}
