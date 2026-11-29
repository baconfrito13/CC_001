import { describe, expect, it } from "vitest";
import {
  createTracker,
  EVENT_DICTIONARY,
  logEventSink,
  MemoryEventSink,
} from "@/lib/events";

const NOW = new Date("2026-03-01T10:00:00.000Z");

describe("event dictionary (SR-09)", () => {
  it("accepts the documented properties and stamps the time", () => {
    const memory = new MemoryEventSink();
    const tracker = createTracker([memory], { now: () => NOW });
    tracker.track("signup_completed", { method: "code", locale: "pt" });
    tracker.track("project_created", { projects_total: 2 });
    tracker.track("sheet_uploaded", { pages: 4, size_mb: 18.2 });
    tracker.track("upload_rejected", { reason: "type", extension: "dwg" });
    tracker.track("scale_set", { source: "manual", ratio: 200 });
    tracker.track("project_deleted", {});
    tracker.track("signup_started", { locale: "en" });
    expect(memory.events.map((e) => e.name)).toEqual([
      "signup_completed",
      "project_created",
      "sheet_uploaded",
      "upload_rejected",
      "scale_set",
      "project_deleted",
      "signup_started",
    ]);
    expect(memory.events[0]).toEqual({
      name: "signup_completed",
      props: { method: "code", locale: "pt" },
      at: NOW,
    });
  });

  it("drops an event that carries a property it does not define, such as an email or a file name", () => {
    const memory = new MemoryEventSink();
    const invalid: string[] = [];
    const tracker = createTracker([memory], { onInvalid: (name) => invalid.push(name) });
    // reason: the point of the test is to pass properties the types forbid
    const loose = tracker.track as (name: string, props: unknown) => void;
    loose("signup_completed", {
      method: "code",
      locale: "pt",
      email: "ana@empresa-exemplo.pt",
    });
    loose("upload_rejected", {
      reason: "type",
      extension: "dwg",
      fileName: "obra-x.dwg",
    });
    loose("project_created", { projects_total: 1, name: "Rede de águas" });
    expect(memory.events).toEqual([]);
    expect(invalid).toEqual(["signup_completed", "upload_rejected", "project_created"]);
  });

  it("drops values of the wrong shape and extensions that are not a plain extension", () => {
    const memory = new MemoryEventSink();
    const tracker = createTracker([memory]);
    const loose = tracker.track as (name: string, props: unknown) => void; // reason: see above
    loose("upload_rejected", { reason: "virus", extension: "dwg" });
    loose("upload_rejected", { reason: "type", extension: "Planta Final.dwg" });
    loose("upload_rejected", { reason: "type", extension: "a".repeat(11) });
    loose("scale_set", { source: "manual", ratio: 0 });
    loose("scale_set", { source: "manual", ratio: 10_001 });
    loose("sheet_uploaded", { pages: 0, size_mb: 1 });
    expect(memory.events).toEqual([]);
  });

  it("no event of the dictionary can carry a free-text property", () => {
    // The only string properties are closed enumerations or a bounded extension.
    for (const [name, schema] of Object.entries(EVENT_DICTIONARY)) {
      const shape = (
        schema as unknown as { shape: Record<string, { def: { type: string } }> }
      ).shape; // reason: reading the zod object shape
      for (const [key, field] of Object.entries(shape)) {
        const type = field.def.type;
        if (type === "string") {
          expect(`${name}.${key}`, "free text allowed").toBe("upload_rejected.extension");
        }
      }
    }
  });

  it("writes one JSON line per event to the log sink", () => {
    const lines: string[] = [];
    const tracker = createTracker([logEventSink((line) => lines.push(line))], {
      now: () => NOW,
    });
    tracker.track("scale_set", { source: "detected", ratio: 100 });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      level: "info",
      ts: "2026-03-01T10:00:00.000Z",
      msg: "event",
      event: "scale_set",
      source: "detected",
      ratio: 100,
    });
  });

  it("keeps only the last events in memory", () => {
    const memory = new MemoryEventSink(3);
    const tracker = createTracker([memory]);
    for (let i = 1; i <= 5; i += 1)
      tracker.track("project_created", { projects_total: i });
    expect(memory.events.map((e) => e.props.projects_total)).toEqual([3, 4, 5]);
    expect(memory.named("project_created")).toHaveLength(3);
  });
});

describe("processing events (US-04, US-08; PRD section 9)", () => {
  const record = () => {
    const memory = new MemoryEventSink();
    const invalid: string[] = [];
    const tracker = createTracker([memory], { onInvalid: (name) => invalid.push(name) });
    return { memory, invalid, tracker };
  };

  it("carries the documented properties and nothing else", () => {
    const { memory, invalid, tracker } = record();
    tracker.track("sheet_processed", {
      duration_ms: 480,
      groups: 3,
      elements: 612,
      dominant_share_bucket: "30-40",
    });
    tracker.track("sheet_processing_failed", { reason: "storage_missing" });
    tracker.track("sheet_unsupported_raster", { pages: 1, reason: "raster" });
    tracker.track("sheet_low_style_diversity", {
      dominant_share: 0.95,
      dominant_share_bucket: "90-100",
    });
    tracker.track("quota_reached", { kind: "trial" });
    expect(invalid).toEqual([]);
    expect(memory.events.map((e) => e.name)).toEqual([
      "sheet_processed",
      "sheet_processing_failed",
      "sheet_unsupported_raster",
      "sheet_low_style_diversity",
      "quota_reached",
    ]);
  });

  it("US-04.6: the low-diversity event records the dominant share exactly (0.95)", () => {
    const { memory, tracker } = record();
    tracker.track("sheet_low_style_diversity", {
      dominant_share: 0.95,
      dominant_share_bucket: "90-100",
    });
    expect(memory.named("sheet_low_style_diversity")[0]?.props.dominant_share).toBe(0.95);
  });

  it("US-04.4: a failure reason is an engine code or one of the executor's own, never free text", () => {
    const { memory, invalid, tracker } = record();
    // reason: the point of the test is to pass values the types forbid
    const loose = tracker.track as (name: string, props: unknown) => void;
    loose("sheet_processing_failed", { reason: "cannot read planta-do-cliente.pdf" });
    loose("sheet_processing_failed", { reason: "ana@empresa-exemplo.pt" });
    loose("sheet_processing_failed", { reason: "invalid_pdf", file: "x.pdf" });
    loose("quota_reached", { kind: "free" });
    loose("sheet_low_style_diversity", {
      dominant_share: 1.5,
      dominant_share_bucket: "90-100",
    });
    loose("sheet_processed", {
      duration_ms: 1,
      groups: 1,
      elements: 1,
      dominant_share_bucket: "95%",
    });
    expect(memory.events).toEqual([]);
    expect(invalid).toHaveLength(6);
    for (const reason of [
      "invalid_pdf",
      "encrypted",
      "too_many_elements",
      "timeout",
      "storage_missing",
      "internal",
      "stuck",
    ]) {
      tracker.track("sheet_processing_failed", { reason: reason as never }); // reason: loop over documented literals
    }
    expect(memory.events).toHaveLength(7);
  });
});

describe("the review events (slice S-05, PRD section 9)", () => {
  const record = () => {
    const memory = new MemoryEventSink();
    const invalid: string[] = [];
    const tracker = createTracker([memory], { onInvalid: (name) => invalid.push(name) });
    return { memory, invalid, tracker };
  };

  it("US-05: accepts the events of the review with the properties of the dictionary", () => {
    const { memory, invalid, tracker } = record();
    tracker.track("group_confirmed", { type: "area", unit: "m2" });
    tracker.track("group_rejected", { type: "length", unit: "m" });
    tracker.track("trust_check_answered", { answer: "almost", sample: false });
    tracker.track("activation_reached", { seconds_since_upload: 312, sample: false });
    tracker.track("sheet_credit_returned", { reason: "not_working" });
    expect(invalid).toEqual([]);
    expect(memory.events.map((event) => event.name)).toEqual([
      "group_confirmed",
      "group_rejected",
      "trust_check_answered",
      "activation_reached",
      "sheet_credit_returned",
    ]);
  });

  it("US-05.4: an activation can never be a sample one, and nothing else is accepted in the review events", () => {
    const { memory, invalid, tracker } = record();
    // reason: the point of the test is to pass values the types forbid
    const loose = tracker.track as (name: string, props: unknown) => void;
    loose("activation_reached", { seconds_since_upload: 5, sample: true });
    loose("activation_reached", { seconds_since_upload: -1, sample: false });
    loose("activation_reached", { seconds_since_upload: 5.5, sample: false });
    loose("trust_check_answered", { answer: "maybe", sample: false });
    loose("trust_check_answered", { answer: "yes" });
    loose("group_confirmed", { type: "area", unit: "m2", group: "Pavimento" });
    loose("group_confirmed", { type: "volume", unit: "m3" });
    loose("group_rejected", { type: "area", unit: "ana@empresa-exemplo.pt" });
    loose("sheet_credit_returned", { reason: "free text from the customer" });
    expect(memory.events).toEqual([]);
    expect(invalid).toHaveLength(9);
  });
});

describe("the map events (slice S-06, PRD section 9)", () => {
  const record = () => {
    const memory = new MemoryEventSink();
    const invalid: string[] = [];
    const tracker = createTracker([memory], { onInvalid: (name) => invalid.push(name) });
    return { memory, invalid, tracker };
  };

  it("US-06: accepts the two map events with the properties of the dictionary", () => {
    const { memory, invalid, tracker } = record();
    tracker.track("measurement_assigned", { unit: "m3", has_thickness: true });
    tracker.track("map_exported", { format: "xlsx", articles: 5, chapters: 2 });
    expect(invalid).toEqual([]);
    expect(memory.events.map((event) => event.props)).toEqual([
      { unit: "m3", has_thickness: true },
      { format: "xlsx", articles: 5, chapters: 2 },
    ]);
  });

  it("US-08/US-12: accepts the payment events with the properties of the dictionary", () => {
    const { memory, invalid, tracker } = record();
    tracker.track("checkout_started", { kind: "pass", pass_size: 60 });
    tracker.track("checkout_started", {
      kind: "subscription",
      plan: "empresa",
      interval: "month",
    });
    tracker.track("purchase_completed", {
      kind: "pass",
      pass_size: 60,
      amount_eur: 129,
      founder_price: false,
    });
    tracker.track("purchase_completed", {
      kind: "subscription",
      plan: "empresa",
      interval: "month",
      amount_eur: 79,
      founder_price: true,
    });
    tracker.track("payment_failed", { plan: "empresa" });
    tracker.track("grace_period_started", { plan: "empresa" });
    tracker.track("subscription_canceled", { plan: "empresa", reason: "too_expensive" });
    expect(invalid).toEqual([]);
    expect(memory.events.map((event) => event.name)).toEqual([
      "checkout_started",
      "checkout_started",
      "purchase_completed",
      "purchase_completed",
      "payment_failed",
      "grace_period_started",
      "subscription_canceled",
    ]);
  });

  it("SR-09: payment events carry no free text, no email and no unknown plan or reason", () => {
    const { memory, invalid, tracker } = record();
    const loose = (name: string, props: unknown) =>
      (tracker.track as (n: string, p: unknown) => void)(name, props);
    loose("subscription_canceled", { plan: "empresa", reason: "o preço é uma loucura" });
    loose("subscription_canceled", { plan: "premium", reason: "other" });
    loose("payment_failed", { plan: "empresa", email: "ana@empresa.pt" });
    loose("purchase_completed", { kind: "pass", amount_eur: -1, founder_price: false });
    loose("purchase_completed", { kind: "gift", amount_eur: 1, founder_price: false });
    loose("checkout_started", { kind: "pass", pass_size: 0 });
    expect(memory.events).toEqual([]);
    expect(invalid).toHaveLength(6);
  });

  it("SR-09: no project, file, article or chapter name can ride along, and the values have a shape", () => {
    const { memory, invalid, tracker } = record();
    // reason: the point of the test is to pass values the types forbid
    const loose = tracker.track as (name: string, props: unknown) => void;
    loose("measurement_assigned", {
      unit: "m2",
      has_thickness: false,
      article: "Pavimento",
    });
    loose("measurement_assigned", { unit: "km", has_thickness: false });
    loose("measurement_assigned", { unit: "m2" });
    loose("map_exported", { format: "csv", articles: 1, chapters: 1 });
    loose("map_exported", { format: "xlsx", articles: -1, chapters: 1 });
    loose("map_exported", { format: "xlsx", articles: 1.5, chapters: 1 });
    loose("map_exported", {
      format: "xlsx",
      articles: 1,
      chapters: 1,
      project: "Moradia",
    });
    expect(memory.events).toEqual([]);
    expect(invalid).toHaveLength(7);
  });
});
