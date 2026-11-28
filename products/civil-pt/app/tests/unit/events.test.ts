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
