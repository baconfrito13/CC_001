import { describe, expect, it } from "vitest";
import { analyzeSheet, decodeGeometryPackage, gunzipPackage } from "@/lib/engine";
import { MAX_CONCURRENT_SHEETS } from "@/lib/processing/executor";
import {
  blankPage,
  poorStyleSheet38k,
  rasterOnly,
  VECTOR_A2,
  vectorA2,
} from "../../fixtures/sheets";
import { MINUTE } from "../support/documents-world";
import { type ProcessingWorld, processingWorld } from "../support/processing-world";

/** A promise a test settles by hand. */
function deferred() {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** Ask for the sheet and run the executor until the queue is empty. */
async function process(w: ProcessingWorld, userId: string, sheetId: string) {
  const asked = await w.processing.request({ userId, sheetId });
  expect(asked.ok, JSON.stringify(asked)).toBe(true);
  return w.executor.drain();
}

const eventNames = (w: ProcessingWorld) => w.events.events.map((e) => e.name);

describe("a sheet that can be measured (US-04 criteria 1 and 5)", () => {
  it("US-04.1: stores the groups with the exact quantities, charges one sheet and keeps the geometry package", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { projectId, sheets } = await w.sheetsFrom(user, vectorA2());
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");

    expect(await process(w, user, sheet.id)).toBe(1);

    const done = await w.store.workspace.getSheet({ userId: user, sheetId: sheet.id });
    expect(done).toMatchObject({
      status: "ready",
      elementCount: 3,
      groupCount: 3,
      needsRecalc: false,
    });
    expect(done?.dominantShare).toBeCloseTo(1 / 3, 3);
    expect(await w.balanceOf(user)).toBe(4);

    const groups = await w.store.workspace.listSheetGroups({
      userId: user,
      sheetId: sheet.id,
    });
    const room = groups.find((g) => g.stroke === VECTOR_A2.colours.rectangle);
    expect(room?.areaM2).toBeCloseTo(VECTOR_A2.rectangle.area, 2);
    expect(room?.perimeterM).toBeCloseTo(VECTOR_A2.rectangle.perimeter, 2);
    const line = groups.find((g) => g.kind === "length");
    expect(line?.lengthM).toBeCloseTo(VECTOR_A2.polylineLength, 2);

    // The package the viewer will read is where the sheet says it is, and decodes.
    const path = `${user}/${projectId}/${sheet.id}.rgeo`;
    const stored = await w.storage.get({ bucket: "geometry", path });
    if (!stored) throw new Error("the geometry package was not stored");
    const decoded = decodeGeometryPackage(await gunzipPackage(stored));
    expect(decoded.sheet.elements.count).toBe(3);
    expect(decoded.assignment.groups).toHaveLength(3);

    expect(w.events.named("sheet_processed").map((e) => e.props)).toEqual([
      {
        duration_ms: 0,
        groups: 3,
        elements: 3,
        dominant_share_bucket: "30-40",
      },
    ]);
  });

  it("US-08.7: processing it again charges nothing more and replaces the groups", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { sheets } = await w.sheetsFrom(user, vectorA2());
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    await process(w, user, sheet.id);
    expect(await w.balanceOf(user)).toBe(4);

    const again = await w.processing.request({ userId: user, sheetId: sheet.id });
    expect(again).toMatchObject({ ok: true, charged: false });
    expect(await w.statusOf(user, sheet.id)).toBe("queued");
    await w.executor.drain();
    expect(await w.statusOf(user, sheet.id)).toBe("ready");
    expect(await w.balanceOf(user)).toBe(4);
    expect(
      (await w.store.workspace.getSheet({ userId: user, sheetId: sheet.id }))?.groupCount,
    ).toBe(3);
    expect(w.events.named("sheet_processed")).toHaveLength(2);
  });

  it("US-03.3: a sheet measured again after a scale change uses the new scale, for free", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { sheets } = await w.sheetsFrom(user, vectorA2(), { scale: 100 });
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    await process(w, user, sheet.id);

    await w.service.setScale({ userId: user, sheetId: sheet.id, ratio: 200 });
    expect(
      (await w.store.workspace.getSheet({ userId: user, sheetId: sheet.id }))
        ?.needsRecalc,
    ).toBe(true);
    await process(w, user, sheet.id);

    const after = await w.store.workspace.getSheet({ userId: user, sheetId: sheet.id });
    expect(after).toMatchObject({ status: "ready", needsRecalc: false, scaleRatio: 200 });
    const room = (
      await w.store.workspace.listSheetGroups({ userId: user, sheetId: sheet.id })
    ).find((g) => g.stroke === VECTOR_A2.colours.rectangle);
    // Twice the scale denominator: four times the area.
    expect(room?.areaM2).toBeCloseTo(VECTOR_A2.rectangle.area * 4, 1);
    expect(await w.balanceOf(user)).toBe(4);
  });

  it("US-03.3: a scale changed while the sheet is being measured leaves it flagged to recalculate", async () => {
    let changeScale: () => Promise<unknown> = async () => {};
    const w = processingWorld({ beforeRun: () => changeScale().then(() => {}) });
    const user = await w.trialUser(5);
    const { sheets } = await w.sheetsFrom(user, vectorA2(), { scale: 100 });
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    changeScale = () =>
      w.service.setScale({ userId: user, sheetId: sheet.id, ratio: 50 });
    await process(w, user, sheet.id);
    expect(
      await w.store.workspace.getSheet({ userId: user, sheetId: sheet.id }),
    ).toMatchObject({
      status: "ready",
      scaleRatio: 50,
      needsRecalc: true,
    });
  });
});

describe("a sheet that is refused costs nothing (US-04 criteria 2 and 6, US-08 criterion 5)", () => {
  it("US-04.2: an image-only sheet is refused, the reservation is released and the event fires", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { sheets } = await w.sheetsFrom(user, rasterOnly());
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    await process(w, user, sheet.id);

    expect(
      await w.store.workspace.getSheet({ userId: user, sheetId: sheet.id }),
    ).toMatchObject({
      status: "unsupported_raster",
      elementCount: 0,
      groupCount: 0,
    });
    expect(await w.balanceOf(user)).toBe(5);
    expect(w.events.named("sheet_unsupported_raster").map((e) => e.props)).toEqual([
      { pages: 1, reason: "raster" },
    ]);
    expect(eventNames(w)).not.toContain("sheet_processed");
  });

  it("a blank page is refused the same way, with its own reason in the event", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { sheets } = await w.sheetsFrom(user, blankPage());
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    await process(w, user, sheet.id);
    expect(await w.statusOf(user, sheet.id)).toBe("unsupported_raster");
    expect(await w.balanceOf(user)).toBe(5);
    expect(w.events.named("sheet_unsupported_raster").map((e) => e.props)).toEqual([
      { pages: 1, reason: "no_geometry" },
    ]);
  });

  it("US-04.6: a sheet with one dominant style is refused with its share and costs nothing", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { sheets } = await w.sheetsFrom(user, poorStyleSheet38k());
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    await process(w, user, sheet.id);

    expect(
      await w.store.workspace.getSheet({ userId: user, sheetId: sheet.id }),
    ).toMatchObject({
      status: "low_diversity",
      elementCount: 38_000,
      dominantShare: 0.95,
      groupCount: 0,
    });
    expect(await w.balanceOf(user)).toBe(5);
    expect(w.events.named("sheet_low_style_diversity").map((e) => e.props)).toEqual([
      { dominant_share: 0.95, dominant_share_bucket: "90-100" },
    ]);
    // Nothing is stored for a sheet that was not measured.
    expect(w.storage.count("geometry")).toBe(0);
  });

  it("US-04.6: LOW_DIVERSITY_SHARE decides: at 0.96 the same sheet is measured and charged", async () => {
    const w = processingWorld({ limits: { lowDiversityShare: 0.96 } });
    const user = await w.trialUser(5);
    const { sheets } = await w.sheetsFrom(user, poorStyleSheet38k());
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    await process(w, user, sheet.id);
    expect(await w.statusOf(user, sheet.id)).toBe("ready");
    expect(await w.balanceOf(user)).toBe(4);
  });
});

describe("a run that fails costs nothing and records why (US-04 criterion 4)", () => {
  async function failing(
    w: ProcessingWorld,
    prepare: (path: string, sheetId: string) => Promise<void>,
  ) {
    const user = await w.trialUser(5);
    const { documentId, sheets } = await w.sheetsFrom(user, vectorA2());
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    const document = await w.store.workspace.getDocument({ userId: user, documentId });
    await prepare(document?.storagePath ?? "", sheet.id);
    await process(w, user, sheet.id);
    return { user, sheet };
  }

  it("US-04.4: a PDF that is gone from storage fails the sheet, with the cause, and the balance does not move", async () => {
    const w = processingWorld();
    const { user, sheet } = await failing(w, async (path) => {
      await w.storage.remove({ bucket: "uploads", paths: [path] });
    });
    expect(await w.statusOf(user, sheet.id)).toBe("failed");
    expect(await w.balanceOf(user)).toBe(5);
    expect(w.events.named("sheet_processing_failed").map((e) => e.props)).toEqual([
      { reason: "storage_missing" },
    ]);
  });

  it("US-04.4: a damaged PDF fails with the engine's code", async () => {
    const w = processingWorld();
    const { user, sheet } = await failing(w, async (path) => {
      await w.storage.put({
        bucket: "uploads",
        path,
        body: new TextEncoder().encode("%PDF-1.7 this is not a pdf"),
        contentType: "application/pdf",
      });
    });
    expect(await w.statusOf(user, sheet.id)).toBe("failed");
    expect(await w.balanceOf(user)).toBe(5);
    expect(w.events.named("sheet_processing_failed")[0]?.props).toEqual({
      reason: "invalid_pdf",
    });
  });

  it("US-04.4: a sheet over PROCESSING_MAX_ELEMENTS fails with its own code", async () => {
    const w = processingWorld({ limits: { maxElements: 2 } });
    const { user, sheet } = await failing(w, async () => {});
    expect(await w.statusOf(user, sheet.id)).toBe("failed");
    expect(await w.balanceOf(user)).toBe(5);
    expect(w.events.named("sheet_processing_failed")[0]?.props).toEqual({
      reason: "too_many_elements",
    });
  });

  it("US-04.4 / SR-09: an unexpected error is 'internal', and what it says never reaches the logs or the events", async () => {
    const w = processingWorld({
      analyze: async () => {
        throw new Error("cannot read planta-do-cliente-confidencial.pdf of a@b.pt");
      },
    });
    const { user, sheet } = await failing(w, async () => {});
    expect(await w.statusOf(user, sheet.id)).toBe("failed");
    expect(await w.balanceOf(user)).toBe(5);
    expect(w.events.named("sheet_processing_failed")[0]?.props).toEqual({
      reason: "internal",
    });
    const everything = [...w.logged, JSON.stringify(w.events.events)].join("\n");
    expect(everything).not.toContain("confidencial");
    expect(everything).not.toContain("a@b.pt");
    expect(w.logged.some((line) => line.includes("sheet_processing_error"))).toBe(true);
  });

  it("US-04.4: a failed sheet can be asked for again and, when it works, is charged once", async () => {
    let broken = true;
    const w = processingWorld({
      analyze: async (bytes, options) => {
        if (broken) throw new Error("transient");
        return analyzeSheet(bytes, options);
      },
    });
    const { user, sheet } = await failing(w, async () => {});
    expect(await w.statusOf(user, sheet.id)).toBe("failed");
    broken = false;
    await process(w, user, sheet.id);
    expect(await w.statusOf(user, sheet.id)).toBe("ready");
    expect(await w.balanceOf(user)).toBe(4);
  });

  it("US-08.7: a re-run that fails on a sheet already paid for keeps it paid and keeps its old groups", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { documentId, sheets } = await w.sheetsFrom(user, vectorA2());
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    await process(w, user, sheet.id);
    const document = await w.store.workspace.getDocument({ userId: user, documentId });
    await w.storage.remove({ bucket: "uploads", paths: [document?.storagePath ?? ""] });

    await process(w, user, sheet.id);
    expect(await w.statusOf(user, sheet.id)).toBe("failed");
    expect(await w.balanceOf(user)).toBe(4);
    expect(
      await w.store.workspace.listSheetGroups({ userId: user, sheetId: sheet.id }),
    ).toHaveLength(3);
  });
});

describe("an executor that is too late (US-04 criterion 5)", () => {
  const cases = [
    { name: "ready", bytes: vectorA2, event: "sheet_processed" },
    { name: "image-only", bytes: rasterOnly, event: "sheet_unsupported_raster" },
    {
      name: "one dominant style",
      bytes: poorStyleSheet38k,
      event: "sheet_low_style_diversity",
    },
  ] as const;

  for (const { name, bytes, event } of cases) {
    it(`a sheet failed by the sweep is not settled again by the run that was still going (${name})`, async () => {
      const gate = deferred();
      const w = processingWorld({ beforeRun: () => gate.promise });
      const user = await w.trialUser(5);
      const { sheets } = await w.sheetsFrom(user, bytes());
      const sheet = sheets[0];
      if (!sheet) throw new Error("a sheet was expected");
      await w.processing.request({ userId: user, sheetId: sheet.id });

      const draining = w.executor.drain();
      // Wait until the run has claimed the sheet and is held at the gate.
      for (
        let i = 0;
        i < 50 && (await w.statusOf(user, sheet.id)) !== "processing";
        i += 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(await w.statusOf(user, sheet.id)).toBe("processing");

      w.advance(6 * MINUTE);
      expect(await w.processing.sweepStuck({ limit: 100 })).toBe(1);
      expect(await w.statusOf(user, sheet.id)).toBe("failed");
      expect(await w.balanceOf(user)).toBe(5);

      gate.release();
      await draining;
      // The late result was thrown away: no free ready sheet, no second status, no event for it.
      expect(await w.statusOf(user, sheet.id)).toBe("failed");
      expect(await w.balanceOf(user)).toBe(5);
      expect(eventNames(w)).not.toContain(event);
      expect(w.events.named("sheet_processing_failed").map((e) => e.props)).toEqual([
        { reason: "stuck" },
      ]);
      expect(w.logged.some((line) => line.includes("sheet_result_discarded"))).toBe(true);
    });
  }

  it("a run that fails after the sweep already failed the sheet does not record a second failure", async () => {
    const gate = deferred();
    const w = processingWorld({
      beforeRun: () => gate.promise,
      analyze: async () => {
        throw new Error("late");
      },
    });
    const user = await w.trialUser(5);
    const { sheets } = await w.sheetsFrom(user, vectorA2());
    const sheet = sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    await w.processing.request({ userId: user, sheetId: sheet.id });
    const draining = w.executor.drain();
    for (
      let i = 0;
      i < 50 && (await w.statusOf(user, sheet.id)) !== "processing";
      i += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    w.advance(6 * MINUTE);
    await w.processing.sweepStuck({ limit: 100 });
    gate.release();
    await draining;
    expect(w.events.named("sheet_processing_failed").map((e) => e.props)).toEqual([
      { reason: "stuck" },
    ]);
  });
});

describe("draining the queue (US-04 criterion 5)", () => {
  it("measures every queued sheet, oldest first, and then reports an empty queue", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { sheets } = await w.sheetsFrom(user, vectorA2());
    const other = await w.trialUser(5);
    const theirs = await w.sheetsFrom(other, vectorA2());
    const ids = [
      { user, sheetId: sheets[0]?.id ?? "" },
      { user: other, sheetId: theirs.sheets[0]?.id ?? "" },
    ];
    for (const entry of ids) {
      await w.processing.request({ userId: entry.user, sheetId: entry.sheetId });
      w.advance(1_000);
    }
    expect(await w.executor.drain()).toBe(2);
    for (const entry of ids)
      expect(await w.statusOf(entry.user, entry.sheetId)).toBe("ready");
    expect(await w.executor.drain()).toBe(0);
  });

  it("stops after `maxSheets` and leaves the rest queued for the next run", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const made = await Promise.all([0, 1, 2].map(() => w.sheetsFrom(user, vectorA2())));
    for (const entry of made) {
      await w.processing.request({ userId: user, sheetId: entry.sheets[0]?.id ?? "" });
    }
    expect(await w.executor.drain({ maxSheets: 1 })).toBeGreaterThanOrEqual(1);
    expect((await w.store.processing.depth()).queued).toBeLessThanOrEqual(2);
    await w.executor.drain();
    expect(await w.store.processing.depth()).toEqual({ queued: 0, processing: 0 });
  });

  it("ADR 0005: never more than two sheets at a time in one process, even with several runs at once", async () => {
    let active = 0;
    let peak = 0;
    const gate = deferred();
    const w = processingWorld({
      analyze: async (bytes, options) => {
        active += 1;
        peak = Math.max(peak, active);
        try {
          await gate.promise;
          return await analyzeSheet(bytes, options);
        } finally {
          active -= 1;
        }
      },
    });
    const users = [await w.trialUser(5), await w.trialUser(5), await w.trialUser(5)];
    for (const user of users) {
      const { sheets } = await w.sheetsFrom(user, vectorA2());
      await w.processing.request({ userId: user, sheetId: sheets[0]?.id ?? "" });
      w.advance(1_000);
    }

    const runs = [w.executor.drain(), w.executor.drain()];
    for (let i = 0; i < 50 && peak < MAX_CONCURRENT_SHEETS; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(peak).toBe(MAX_CONCURRENT_SHEETS);
    expect(active).toBe(MAX_CONCURRENT_SHEETS);
    gate.release();
    const started = (await Promise.all(runs)).reduce((sum, n) => sum + n, 0);
    expect(started).toBe(3);
    expect(peak).toBe(MAX_CONCURRENT_SHEETS);
    for (const user of users) expect(await w.balanceOf(user)).toBe(4);
  });

  it("a queue that cannot be read ends the run quietly, without taking the request down", async () => {
    const w = processingWorld();
    w.store.processing.claimNext = async () => {
      throw Object.assign(new Error("connection reset"), { code: "ECONNRESET" });
    };
    expect(await w.executor.drain()).toBe(0);
    expect(w.logged.some((line) => line.includes("queue_claim_failed"))).toBe(true);
  });
});
