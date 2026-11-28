import { z } from "zod";
import { CANCELLATION_REASONS, PLAN_KEYS } from "@/lib/billing/plans";
import { logger } from "@/lib/core/logger";
import { devRoutesEnabled } from "@/lib/dev";
import { ENGINE_ERROR_CODES } from "@/lib/engine/errors";
import { getEnv } from "@/lib/env";

/**
 * Product events emitted by the server (docs/02-product.md section 9).
 *
 * The dictionary is the contract: every event has a fixed, strict set of properties and none
 * can carry personal data (SR-09): no email, no project or file name, no free text. An event
 * with an unknown property or a value of the wrong shape is rejected, not logged. The browser
 * analytics (PostHog, after consent) is separate; these are the events that only the server
 * can know, so they work without consent and identify nobody.
 */

const locale = z.enum(["en", "pt"]);
/** A file extension, lower case, at most 10 letters or digits ("pdf", "dwg", ""). */
const extension = z.string().regex(/^[a-z0-9]{0,10}$/);
/** Share of the elements in the commonest style, in steps of ten points. */
export const SHARE_BUCKETS = [
  "0-10",
  "10-20",
  "20-30",
  "30-40",
  "40-50",
  "50-60",
  "60-70",
  "70-80",
  "80-90",
  "90-100",
] as const;
const shareBucket = z.enum(SHARE_BUCKETS);

/** The bucket of a share between 0 and 1 (100 % falls in the last one). */
export function shareBucketOf(share: number): (typeof SHARE_BUCKETS)[number] {
  const index = Math.min(Math.max(Math.floor(share * 10), 0), SHARE_BUCKETS.length - 1);
  return SHARE_BUCKETS[index] ?? "90-100";
}
/**
 * Why processing failed: an engine code, or one of the executor's own. Never free text: a
 * message could quote the file.
 */
export const PROCESSING_FAILURES = [
  ...ENGINE_ERROR_CODES,
  "storage_missing",
  "internal",
  "stuck",
] as const;
export type ProcessingFailure = (typeof PROCESSING_FAILURES)[number];

const groupType = z.enum(["area", "length"]);
const groupUnit = z.enum(["m2", "m"]);

export const EVENT_DICTIONARY = {
  signup_started: z.strictObject({ locale }),
  signup_completed: z.strictObject({ method: z.enum(["code", "link"]), locale }),
  project_created: z.strictObject({ projects_total: z.number().int().nonnegative() }),
  project_deleted: z.strictObject({}),
  sheet_uploaded: z.strictObject({
    pages: z.number().int().positive(),
    size_mb: z.number().nonnegative(),
  }),
  upload_rejected: z.strictObject({
    reason: z.enum(["type", "size", "pages", "interrupted"]),
    extension,
  }),
  scale_set: z.strictObject({
    source: z.enum(["detected", "manual"]),
    ratio: z.number().int().min(1).max(10_000),
  }),
  // Processing (slice S-04, PRD section 9)
  sheet_processed: z.strictObject({
    duration_ms: z.number().int().nonnegative(),
    groups: z.number().int().nonnegative(),
    elements: z.number().int().nonnegative(),
    dominant_share_bucket: shareBucket,
  }),
  sheet_processing_failed: z.strictObject({ reason: z.enum(PROCESSING_FAILURES) }),
  sheet_unsupported_raster: z.strictObject({
    pages: z.literal(1),
    // `no_geometry`: a blank or text-only page, refused with the same message (build doc 5.5).
    reason: z.enum(["raster", "no_geometry"]),
  }),
  sheet_low_style_diversity: z.strictObject({
    dominant_share: z.number().min(0).max(1),
    dominant_share_bucket: shareBucket,
  }),
  quota_reached: z.strictObject({ kind: z.enum(["trial", "subscription", "pass"]) }),
  // Review (slice S-05, PRD section 9). `type` is what the group measures, `unit` the unit of
  // its quantity; the review is the server's: it is the one that knows the state really changed.
  group_confirmed: z.strictObject({ type: groupType, unit: groupUnit }),
  group_rejected: z.strictObject({ type: groupType, unit: groupUnit }),
  trust_check_answered: z.strictObject({
    answer: z.enum(["yes", "almost", "no"]),
    sample: z.boolean(),
  }),
  // Only a real sheet can activate (US-05 criterion 4): `sample` is always false here.
  activation_reached: z.strictObject({
    seconds_since_upload: z.number().int().nonnegative(),
    sample: z.literal(false),
  }),
  sheet_credit_returned: z.strictObject({ reason: z.enum(["not_working"]) }),
  // Quantity map (slice S-06, PRD section 9). Never a name: not the article's, the chapter's,
  // the project's nor the file's. `has_thickness` is true for a volume article.
  measurement_assigned: z.strictObject({
    unit: z.enum(["m", "m2", "m3"]),
    has_thickness: z.boolean(),
  }),
  map_exported: z.strictObject({
    format: z.literal("xlsx"),
    articles: z.number().int().nonnegative(),
    chapters: z.number().int().nonnegative(),
  }),
  // Payments (slice S-07, PRD section 9). `kind` is what was bought; a Pass says `pass_size`, a
  // subscription says `plan` and `interval`. Amounts are euros without VAT. Raised by the server
  // after a checkout is created and by the verified Stripe webhooks: nobody can fake them.
  checkout_started: z.strictObject({
    kind: z.enum(["pass", "subscription"]),
    pass_size: z.number().int().positive().optional(),
    plan: z.enum(PLAN_KEYS).optional(),
    interval: z.literal("month").optional(),
  }),
  purchase_completed: z.strictObject({
    kind: z.enum(["pass", "subscription"]),
    pass_size: z.number().int().positive().optional(),
    plan: z.enum(PLAN_KEYS).optional(),
    interval: z.literal("month").optional(),
    amount_eur: z.number().nonnegative(),
    founder_price: z.boolean(),
  }),
  payment_failed: z.strictObject({ plan: z.enum(PLAN_KEYS) }),
  grace_period_started: z.strictObject({ plan: z.enum(PLAN_KEYS) }),
  // `reason` is one of Stripe's fixed codes, never the customer's own words.
  subscription_canceled: z.strictObject({
    plan: z.enum(PLAN_KEYS),
    reason: z.enum(CANCELLATION_REASONS),
  }),
  // The account's own data (slice S-08, PRD section 9). Nothing identifies the account; deleting
  // it says only whether a subscription had to be cancelled.
  sample_project_opened: z.strictObject({ created: z.boolean() }),
  account_export_requested: z.strictObject({ projects: z.number().int().nonnegative() }),
  account_deleted: z.strictObject({ had_subscription: z.boolean() }),
} as const;

export type EventName = keyof typeof EVENT_DICTIONARY;
export type EventProps<N extends EventName> = z.input<(typeof EVENT_DICTIONARY)[N]>;

export interface RecordedEvent {
  name: EventName;
  props: Record<string, string | number | boolean>;
  at: Date;
}

export interface EventSink {
  record(event: RecordedEvent): void;
}

/** One JSON line per event on stdout: the hosting provider's log is the store for now. */
export function logEventSink(print: (line: string) => void = console.log): EventSink {
  return {
    record(event) {
      print(
        JSON.stringify({
          level: "info",
          ts: event.at.toISOString(),
          msg: "event",
          event: event.name,
          ...event.props,
        }),
      );
    },
  };
}

/** Keeps the last events in memory, for tests and the development inspector. */
export class MemoryEventSink implements EventSink {
  readonly events: RecordedEvent[] = [];

  constructor(private readonly limit = 200) {}

  record(event: RecordedEvent): void {
    this.events.push(event);
    if (this.events.length > this.limit) this.events.shift();
  }

  named(name: EventName): RecordedEvent[] {
    return this.events.filter((event) => event.name === name);
  }
}

export interface Tracker {
  track<N extends EventName>(name: N, props: EventProps<N>): void;
}

/**
 * The validating front of the sinks. A bad event is a programming error: it is dropped (a
 * product event must never break the request that raised it) and reported to `onInvalid`.
 */
export function createTracker(
  sinks: readonly EventSink[],
  options: { now?: () => Date; onInvalid?: (name: string) => void } = {},
): Tracker {
  const now = options.now ?? (() => new Date());
  return {
    track(name, props) {
      const parsed = EVENT_DICTIONARY[name].safeParse(props);
      if (!parsed.success) {
        options.onInvalid?.(name);
        return;
      }
      const event: RecordedEvent = { name, props: parsed.data, at: now() };
      for (const sink of sinks) sink.record(event);
    },
  };
}

const SLOT = Symbol.for("rastoplan.events");
const TEST_MODE_EVENT_WINDOW = 50_000;
type Slot = { [SLOT]?: { tracker: Tracker; memory: MemoryEventSink } };

/** The process-wide tracker (shared by every route bundle through globalThis). */
export function getEvents(): { tracker: Tracker; memory: MemoryEventSink } {
  const holder = globalThis as unknown as Slot; // reason: attaching a private symbol slot
  if (!holder[SLOT]) {
    // `/api/dev/state` shows this buffer to the e2e tests, which count an event before and after
    // an action. On a server that stays up, the 200 most recent events of every kind are a window
    // that slides while they count, so the count of one kind can stay put or even drop (D-005):
    // test mode keeps a window no suite fills. Production keeps the small one (it is only a buffer).
    const memory = new MemoryEventSink(
      devRoutesEnabled(getEnv()) ? TEST_MODE_EVENT_WINDOW : undefined,
    );
    holder[SLOT] = {
      memory,
      tracker: createTracker([logEventSink(), memory], {
        onInvalid: (name) => logger.error("event_invalid", { error_code: name }),
      }),
    };
  }
  return holder[SLOT];
}
