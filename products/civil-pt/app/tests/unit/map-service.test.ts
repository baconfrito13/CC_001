import { describe, expect, it } from "vitest";
import { summarize } from "@/lib/map/quantities";
import { mapWorld } from "../support/map-world";
import { readXlsx } from "../support/xlsx";

/** vectorA2 has a 12.40 x 8.25 m room, a 40 m line and a circle: two areas and a line. */
async function setup(confirm = 3) {
  const w = mapWorld();
  const user = await w.trialUser(5);
  const made = await w.project(user, confirm);
  const room = made.groups.find((g) => g.kind === "area" && (g.areaM2 ?? 0) > 100);
  const circle = made.groups.find((g) => g.kind === "area" && (g.areaM2 ?? 0) < 100);
  const line = made.groups.find((g) => g.kind === "length");
  if (!room || !circle || !line) throw new Error("the sheet should have three groups");
  return { w, user, ...made, room, circle, line };
}

describe("US-06: creating chapters and articles", () => {
  it("a chapter is numbered after the ones that exist and keeps its title", async () => {
    const { w, user, projectId } = await setup();
    const one = await w.chapter(user, projectId, "Pavimentos");
    const two = await w.chapter(user, projectId, "Drenagem");
    expect([one.code, two.code]).toEqual(["1", "2"]);
    expect(two).toMatchObject({ kind: "chapter", title: "Drenagem", unit: null });
  });

  it("an article is numbered under its chapter, starts in m² with no designation, and may be typed over", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await w.chapter(user, projectId);
    const blank = w.must(
      await w.map.createNode({
        userId: user,
        projectId,
        kind: "article",
        parentId: chapter.id,
      }),
    ).node;
    expect(blank).toMatchObject({ code: "1.1", title: "", unit: "m2", thicknessM: null });
    const typed = await w.article(user, projectId, chapter.id, {
      title: "  Lancil  ",
      unit: "m",
      code: "1.7",
    });
    expect(typed).toMatchObject({ code: "1.7", title: "Lancil", unit: "m" });
  });

  it("a chapter needs a title; a volume needs a thickness between 0.001 and 100 m", async () => {
    const { w, user, projectId } = await setup();
    expect(
      await w.map.createNode({ userId: user, projectId, kind: "chapter", title: "   " }),
    ).toEqual({ ok: false, reason: "invalid", field: "title" });
    const chapter = await w.chapter(user, projectId);
    for (const thicknessM of [undefined, null, 0, -0.1, 0.0004, 100.1, Number.NaN]) {
      expect(
        await w.map.createNode({
          userId: user,
          projectId,
          kind: "article",
          parentId: chapter.id,
          unit: "m3",
          ...(thicknessM === undefined ? {} : { thicknessM }),
        }),
      ).toEqual({ ok: false, reason: "invalid", field: "thickness" });
    }
    const volume = await w.article(user, projectId, chapter.id, {
      unit: "m3",
      thicknessM: 0.05,
    });
    expect(volume.thicknessM).toBe(0.05);
  });

  it("US-02.6: another user's project, and a parent that is not a chapter of the project, are refused", async () => {
    const { w, user, projectId } = await setup();
    const other = await w.trialUser(5);
    const chapter = await w.chapter(user, projectId);
    const article = await w.article(user, projectId, chapter.id);
    expect(
      await w.map.createNode({ userId: other, projectId, kind: "chapter", title: "x" }),
    ).toEqual({ ok: false, reason: "not_found" });
    expect(
      await w.map.createNode({
        userId: user,
        projectId,
        kind: "article",
        parentId: article.id,
      }),
    ).toEqual({ ok: false, reason: "parent_invalid" });
    expect(await w.map.createNode({ userId: user, projectId, kind: "article" })).toEqual({
      ok: false,
      reason: "parent_invalid",
    });
  });

  it("T-07: limits the edits an account can make in an hour, and says when to come back", async () => {
    const w = mapWorld({ map: { editsPerHour: 3 } });
    const user = await w.trialUser(5);
    const made = await w.project(user);
    for (let i = 0; i < 3; i += 1) await w.chapter(user, made.projectId, `Cap ${i}`);
    const over = await w.map.createNode({
      userId: user,
      projectId: made.projectId,
      kind: "chapter",
      title: "Mais um",
    });
    expect(over).toMatchObject({ ok: false, reason: "rate_limited" });
    expect((over as { retryAfterSeconds: number }).retryAfterSeconds).toBeGreaterThan(0);
    w.advance(61 * 60_000);
    expect(
      (
        await w.map.createNode({
          userId: user,
          projectId: made.projectId,
          kind: "chapter",
          title: "Já pode",
        })
      ).ok,
    ).toBe(true);
  });
});

describe("US-06: editing and deleting", () => {
  it("a change of one field keeps the others", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await w.chapter(user, projectId);
    const article = await w.article(user, projectId, chapter.id, {
      title: "Betão",
      unit: "m3",
      thicknessM: 0.05,
      code: "1.1",
    });
    const renamed = w.must(
      await w.map.updateNode({
        userId: user,
        projectId,
        nodeId: article.id,
        patch: { title: "Betão betuminoso" },
      }),
    );
    expect(renamed.node).toMatchObject({
      title: "Betão betuminoso",
      unit: "m3",
      thicknessM: 0.05,
      code: "1.1",
    });
  });

  it("US-06.1: unit m³ and thickness are set together; leaving m³ drops the thickness", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await w.chapter(user, projectId);
    const article = await w.article(user, projectId, chapter.id);
    const volume = w.must(
      await w.map.updateNode({
        userId: user,
        projectId,
        nodeId: article.id,
        patch: { unit: "m3", thicknessM: 0.05 },
      }),
    );
    expect(volume.node).toMatchObject({ unit: "m3", thicknessM: 0.05 });
    // m³ without a thickness is not a state the map has.
    expect(
      await w.map.updateNode({
        userId: user,
        projectId,
        nodeId: volume.node.id,
        patch: { thicknessM: null },
      }),
    ).toEqual({ ok: false, reason: "invalid", field: "thickness" });
    const back = w.must(
      await w.map.updateNode({
        userId: user,
        projectId,
        nodeId: article.id,
        patch: { unit: "m2" },
      }),
    );
    expect(back.node).toMatchObject({ unit: "m2", thicknessM: null });
    // The unit changes alone from m² to m³ only when the article already has a thickness.
    expect(
      await w.map.updateNode({
        userId: user,
        projectId,
        nodeId: article.id,
        patch: { unit: "m3" },
      }),
    ).toEqual({ ok: false, reason: "invalid", field: "thickness" });
  });

  it("a chapter keeps its title (never blank) and no unit, whatever the request says", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await w.chapter(user, projectId);
    expect(
      await w.map.updateNode({
        userId: user,
        projectId,
        nodeId: chapter.id,
        patch: { title: "  " },
      }),
    ).toEqual({ ok: false, reason: "invalid", field: "title" });
    const done = w.must(
      await w.map.updateNode({
        userId: user,
        projectId,
        nodeId: chapter.id,
        patch: { title: "Pavimentos exteriores", unit: "m2" },
      }),
    );
    expect(done.node).toMatchObject({ title: "Pavimentos exteriores", unit: null });
  });

  it("a node that is not the user's is 'not found'", async () => {
    const { w, user, projectId } = await setup();
    const other = await w.trialUser(5);
    const chapter = await w.chapter(user, projectId);
    expect(
      await w.map.updateNode({
        userId: other,
        projectId,
        nodeId: chapter.id,
        patch: { title: "x" },
      }),
    ).toEqual({ ok: false, reason: "not_found" });
    expect(
      await w.map.deleteNode({ userId: other, projectId, nodeId: chapter.id }),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("deleting says how many articles went and how many groups are free again", async () => {
    const { w, user, projectId, sheetId, room, line } = await setup();
    const chapter = await w.chapter(user, projectId);
    const a = await w.article(user, projectId, chapter.id);
    const b = await w.article(user, projectId, chapter.id, { unit: "m" });
    await w.assign(user, sheetId, room, a.id);
    await w.assign(user, sheetId, line, b.id);
    expect(
      await w.map.deleteNode({ userId: user, projectId, nodeId: chapter.id }),
    ).toEqual({
      ok: true,
      articles: 2,
      unassigned: 2,
    });
  });
});

describe("US-06: putting groups in articles", () => {
  it("US-06.1: the answer is the group's new article, and the event names the unit and nothing else", async () => {
    const { w, user, projectId, sheetId, room } = await setup();
    const chapter = await w.chapter(user, projectId);
    const volume = await w.article(user, projectId, chapter.id, {
      title: "Betonilha de regularização",
      unit: "m3",
      thicknessM: 0.05,
    });
    const result = await w.assign(user, sheetId, room, volume.id);
    expect(result).toEqual({ ok: true, groupId: room.id, articleId: volume.id });
    expect(w.eventsNamed("measurement_assigned").map((e) => e.props)).toEqual([
      { unit: "m3", has_thickness: true },
    ]);
  });

  it("US-06.4: moving a group records one event for the move; the same article again, and taking it out, record none", async () => {
    const { w, user, projectId, sheetId, room } = await setup();
    const chapter = await w.chapter(user, projectId);
    const a = await w.article(user, projectId, chapter.id);
    const b = await w.article(user, projectId, chapter.id, { unit: "m" });
    await w.assign(user, sheetId, room, a.id);
    await w.assign(user, sheetId, room, a.id);
    await w.assign(user, sheetId, room, b.id);
    await w.assign(user, sheetId, room, null);
    await w.assign(user, sheetId, room, null);
    expect(w.eventsNamed("measurement_assigned").map((e) => e.props)).toEqual([
      { unit: "m2", has_thickness: false },
      { unit: "m", has_thickness: false },
    ]);
    const view = await w.map.view({ userId: user, projectId });
    expect(view?.groups.find((g) => g.id === room.id)?.articleId).toBeNull();
  });

  it("the refusals of the store reach the caller, and no event is recorded for them", async () => {
    const { w, user, projectId, sheetId, room, line } = await setup(0);
    await w.review.setGroupState({
      userId: user,
      sheetId,
      groupId: room.id,
      state: "confirmed",
    });
    const chapter = await w.chapter(user, projectId);
    const squares = await w.article(user, projectId, chapter.id);
    // The line was never confirmed; the room goes to an article that is not there.
    expect(await w.assign(user, sheetId, line, squares.id)).toEqual({
      ok: false,
      reason: "not_confirmed",
    });
    expect(await w.assign(user, sheetId, room, crypto.randomUUID())).toEqual({
      ok: false,
      reason: "article_not_found",
    });
    // A confirmed line cannot go in an article in m².
    await w.review.setGroupState({
      userId: user,
      sheetId,
      groupId: line.id,
      state: "confirmed",
    });
    expect(await w.assign(user, sheetId, line, squares.id)).toEqual({
      ok: false,
      reason: "incompatible_unit",
    });
    expect(w.eventsNamed("measurement_assigned")).toEqual([]);
  });

  it("T-07: limits the assignments an account can make in an hour", async () => {
    const w = mapWorld({ map: { assignsPerHour: 2 } });
    const user = await w.trialUser(5);
    const made = await w.project(user);
    const chapter = await w.chapter(user, made.projectId);
    const article = await w.article(user, made.projectId, chapter.id);
    const room = made.groups.find((g) => (g.areaM2 ?? 0) > 100);
    await w.assign(user, made.sheetId, room, article.id);
    await w.assign(user, made.sheetId, room, null);
    const over = await w.assign(user, made.sheetId, room, article.id);
    expect(over).toMatchObject({ ok: false, reason: "rate_limited" });
  });
});

describe("US-06: the map page's view", () => {
  it("has the project's name, its nodes and the groups of its processed sheets", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await w.chapter(user, projectId);
    const view = await w.map.view({ userId: user, projectId });
    expect(view).toMatchObject({
      project: { id: projectId, name: "Obra" },
      nodes: [{ id: chapter.id, kind: "chapter" }],
    });
    expect(view?.groups).toHaveLength(3);
    // Nothing that names a storage path or an owner reaches the page.
    expect(JSON.stringify(view)).not.toMatch(/storage|user_?id|userId/i);
  });

  it("is null for a project that is not the user's", async () => {
    const { w, projectId } = await setup();
    const other = await w.trialUser(5);
    expect(await w.map.view({ userId: other, projectId })).toBeNull();
  });
});

describe("US-06.2: the Excel export", () => {
  /** A room (102.30 m²) and a line (40 m) assigned to two articles with designations. */
  async function mapped() {
    const s = await setup();
    const chapter = await s.w.chapter(s.user, s.projectId, "Pavimentos");
    const pav = await s.w.article(s.user, s.projectId, chapter.id, {
      title: "Pavimento em betão betuminoso",
    });
    const kerb = await s.w.article(s.user, s.projectId, chapter.id, {
      title: "Lancil",
      unit: "m",
    });
    await s.w.assign(s.user, s.sheetId, s.room, pav.id);
    await s.w.assign(s.user, s.sheetId, s.line, kerb.id);
    return { ...s, chapter, pav, kerb };
  }

  it("US-06.2: gives an .xlsx with both sheets and the quantities the page shows", async () => {
    const m = await mapped();
    const result = m.w.must(
      await m.w.map.exportWorkbook({
        userId: m.user,
        projectId: m.projectId,
        locale: "pt",
      }),
    );
    expect(result.contentType).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    const { sheets } = readXlsx(result.bytes);
    expect(sheets.map((s) => s.name)).toEqual(["Mapa de Quantidades", "Rasto"]);

    // The screen's numbers: the same function the page calls on the same map.
    const view = await m.w.map.view({ userId: m.user, projectId: m.projectId });
    const shown = summarize({ nodes: view?.nodes ?? [], groups: view?.groups ?? [] });
    const articles = shown.chapters.flatMap((c) => c.articles);
    expect(articles.map((a) => a.cents / 100)).toEqual([102.3, 40]);
    const written = (sheets[0]?.rows ?? []).filter((r) => String(r[0]).startsWith("1."));
    expect(written.map((r) => r[3])).toEqual([102.3, 40]);
    const numberOf = (id: string) => view?.groups.find((g) => g.id === id)?.groupNo;
    expect(sheets[1]?.rows.slice(1).map((r) => [r[2], r[3], r[4]])).toEqual([
      [`Grupo ${numberOf(m.room.id)}`, 102.3, "Confirmado"],
      [`Grupo ${numberOf(m.line.id)}`, 40, "Confirmado"],
    ]);
  });

  it("US-06.2: records the export once and its event carries counts only", async () => {
    const m = await mapped();
    const before = m.w.store.map.exportCount(m.projectId);
    m.w.must(
      await m.w.map.exportWorkbook({
        userId: m.user,
        projectId: m.projectId,
        locale: "pt",
      }),
    );
    expect(m.w.store.map.exportCount(m.projectId)).toBe(before + 1);
    expect(m.w.eventsNamed("map_exported").map((e) => e.props)).toEqual([
      { format: "xlsx", articles: 2, chapters: 1 },
    ]);
    // SR-09: no project, file or article name anywhere in the events.
    expect(JSON.stringify(m.w.events.events)).not.toMatch(/Obra|planta|Lancil|Pavimento/);
  });

  it("the file name is ASCII and says what the project is, without leaking anything else", async () => {
    const m = await mapped();
    const pt = m.w.must(
      await m.w.map.exportWorkbook({
        userId: m.user,
        projectId: m.projectId,
        locale: "pt",
      }),
    );
    expect(pt.fileName).toBe("mapa-de-quantidades-obra.xlsx");
    const en = m.w.must(
      await m.w.map.exportWorkbook({
        userId: m.user,
        projectId: m.projectId,
        locale: "en",
      }),
    );
    expect(en.fileName).toBe("quantity-map-obra.xlsx");
    expect(readXlsx(en.bytes).sheets.map((s) => s.name)).toEqual([
      "Quantity Map",
      "Trace",
    ]);
  });

  it("US-06.3: nothing assigned is refused with its reason, and nothing is recorded", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await w.chapter(user, projectId);
    await w.article(user, projectId, chapter.id, { title: "Pavimento" });
    const result = await w.map.exportWorkbook({ userId: user, projectId, locale: "pt" });
    expect(result).toMatchObject({
      ok: false,
      reason: "blocked",
      blockers: { nothingAssigned: true, missingTitles: [], staleSheets: 0 },
    });
    expect(w.store.map.exportCount(projectId)).toBe(0);
    expect(w.eventsNamed("map_exported")).toEqual([]);
  });

  it("US-06.5: articles without a designation block the export and are named", async () => {
    const m = await mapped();
    const blank1 = await m.w.article(m.user, m.projectId, m.chapter.id, { title: "" });
    const blank2 = await m.w.article(m.user, m.projectId, m.chapter.id, { title: "  " });
    const result = await m.w.map.exportWorkbook({
      userId: m.user,
      projectId: m.projectId,
      locale: "pt",
    });
    expect(result).toMatchObject({
      ok: false,
      reason: "blocked",
      blockers: { nothingAssigned: false, missingTitles: [blank1.id, blank2.id] },
    });
  });

  it("US-03.3: a counted group whose scale changed after it was measured blocks the export", async () => {
    const m = await mapped();
    await m.w.service.setScale({ userId: m.user, sheetId: m.sheetId, ratio: 200 });
    const result = await m.w.map.exportWorkbook({
      userId: m.user,
      projectId: m.projectId,
      locale: "pt",
    });
    expect(result).toMatchObject({
      ok: false,
      reason: "blocked",
      blockers: { staleSheets: 1 },
    });
  });

  it("a rejected group stays in the Rasto, marked as not counting, and out of the quantity", async () => {
    const m = await mapped();
    await m.w.review.setGroupState({
      userId: m.user,
      sheetId: m.sheetId,
      groupId: m.line.id,
      state: "rejected",
    });
    const result = m.w.must(
      await m.w.map.exportWorkbook({
        userId: m.user,
        projectId: m.projectId,
        locale: "pt",
      }),
    );
    const { sheets } = readXlsx(result.bytes);
    const kerb = (sheets[0]?.rows ?? []).find((r) => r[0] === "1.2");
    expect(kerb?.[3]).toBe(0);
    expect(sheets[1]?.rows.map((r) => r[4])).toContain("Rejeitado (não conta)");
  });

  it("T-07: limits the exports an account can make in an hour, and a blocked map is not exported", async () => {
    const w = mapWorld({ map: { exportsPerHour: 1 } });
    const user = await w.trialUser(5);
    const made = await w.project(user);
    const chapter = await w.chapter(user, made.projectId);
    const article = await w.article(user, made.projectId, chapter.id);
    const room = made.groups.find((g) => (g.areaM2 ?? 0) > 100);
    await w.assign(user, made.sheetId, room, article.id);
    expect(
      (
        await w.map.exportWorkbook({
          userId: user,
          projectId: made.projectId,
          locale: "pt",
        })
      ).ok,
    ).toBe(true);
    expect(
      await w.map.exportWorkbook({
        userId: user,
        projectId: made.projectId,
        locale: "pt",
      }),
    ).toMatchObject({ ok: false, reason: "rate_limited" });
  });

  it("US-02.6: another user's project is 'not found' and nothing is produced", async () => {
    const m = await mapped();
    const other = await m.w.trialUser(5);
    expect(
      await m.w.map.exportWorkbook({
        userId: other,
        projectId: m.projectId,
        locale: "pt",
      }),
    ).toEqual({ ok: false, reason: "not_found" });
  });
});
