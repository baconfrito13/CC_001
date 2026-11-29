import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type {
  MapNodeRecord,
  MapUnit,
  ReviewState,
  SheetGroupRecord,
} from "@/lib/data/types";
import { minutes, T0 } from "./ledger.contract";
import { group, inOwnHarness, lineGroup, page } from "./processing.contract";

/**
 * The quantity map contract (slice S-06, US-06): chapters and articles, putting confirmed groups
 * in articles, and the export record. The same scenarios run against the in-memory store and
 * the SQL functions of the migration (and, in `npm run test:pg`, a real Postgres).
 */
export function defineMapContract(
  label: string,
  create: () => Promise<import("./harness").Harness>,
) {
  const title = (part: string) => `quantity map contract (${part}): ${label}`;

  /** Two areas (the first has more elements, so it is "Grupo 1") and a line. */
  const threeGroups = () => [
    group({ elementCount: 2, areaM2: 100, perimeterM: 40 }),
    group({
      styleKey: "#00aa00|-|0.35|@0",
      stroke: "#00aa00",
      elementCount: 1,
      areaM2: 60,
      perimeterM: 32,
    }),
    lineGroup({ lengthM: 25 }),
  ];

  inOwnHarness(title("nodes"), create, (w) => {
    const { h, ws, trialUser } = w;
    const map = () => h().store.map;

    const project = async (user: string, name = "Rede de águas") =>
      (await ws().createProject({ userId: user, name, now: T0 })).id;

    const node = async (
      user: string,
      projectId: string,
      over: {
        kind?: "chapter" | "article";
        parentId?: string | null;
        code?: string;
        title?: string;
        unit?: MapUnit | null;
        thicknessM?: number | null;
      } = {},
    ) => {
      const kind = over.kind ?? "chapter";
      return map().createNode({
        userId: user,
        projectId,
        kind,
        parentId: over.parentId ?? null,
        code: over.code ?? "",
        title: over.title ?? "Pavimentos",
        unit: over.unit === undefined ? (kind === "article" ? "m2" : null) : over.unit,
        thicknessM: over.thicknessM ?? null,
        now: minutes(1),
      });
    };

    const must = <T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> => {
      if (!result.ok) throw new Error(`expected ok: ${JSON.stringify(result)}`);
      return result as Extract<T, { ok: true }>;
    };

    const chapterOf = async (user: string, projectId: string) =>
      must(await node(user, projectId, { code: "1", title: "Pavimentos" })).node;
    const articleOf = async (
      user: string,
      projectId: string,
      parentId: string,
      over: Parameters<typeof node>[2] = {},
    ) =>
      must(
        await node(user, projectId, {
          ...over,
          kind: "article",
          parentId,
        }),
      ).node;

    it("US-06: a project that is not the user's has no map; a new project has an empty one", async () => {
      const ana = await trialUser();
      const bruno = await trialUser();
      const p = await project(ana);
      expect(await map().getMap({ userId: ana, projectId: p })).toEqual({
        nodes: [],
        groups: [],
      });
      expect(await map().getMap({ userId: bruno, projectId: p })).toBeNull();
      expect(await map().getMap({ userId: ana, projectId: randomUUID() })).toBeNull();
    });

    it("US-06: chapters and articles take the next place among their siblings and come back in order", async () => {
      const user = await trialUser();
      const p = await project(user);
      const c1 = await chapterOf(user, p);
      const c2 = must(await node(user, p, { code: "2", title: "Drenagem" })).node;
      const a1 = await articleOf(user, p, c1.id, { code: "1.1", title: "Betão" });
      const a2 = await articleOf(user, p, c1.id, {
        code: "1.2",
        title: "Lancil",
        unit: "m",
      });
      const b1 = await articleOf(user, p, c2.id, {
        code: "2.1",
        title: "Vala",
        unit: "m",
      });
      expect([c1.sortOrder, c2.sortOrder]).toEqual([1, 2]);
      expect([a1.sortOrder, a2.sortOrder, b1.sortOrder]).toEqual([1, 2, 1]);

      const { nodes } = (await map().getMap({ userId: user, projectId: p })) ?? {
        nodes: [] as MapNodeRecord[],
      };
      expect(nodes).toHaveLength(5);
      // Siblings come in their order; the order between a chapter and its articles is not a promise.
      const children = (parentId: string | null) =>
        nodes.filter((n) => n.parentId === parentId).map((n) => n.code);
      expect(children(null)).toEqual(["1", "2"]);
      expect(children(c1.id)).toEqual(["1.1", "1.2"]);
      expect(children(c2.id)).toEqual(["2.1"]);
      expect(nodes.find((n) => n.id === c1.id)).toEqual({
        id: c1.id,
        parentId: null,
        kind: "chapter",
        code: "1",
        title: "Pavimentos",
        unit: null,
        thicknessM: null,
        sortOrder: 1,
      });
    });

    it("US-06: 20 chapters created at the same time get 20 different places", async () => {
      const user = await trialUser();
      const p = await project(user);
      const made = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          node(user, p, { code: String(i + 1), title: `Cap ${i + 1}` }),
        ),
      );
      const orders = made
        .map((result) => must(result).node.sortOrder)
        .sort((a, b) => a - b);
      expect(orders).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    });

    it("US-06: an article goes under a chapter of the same project, and a chapter under nothing", async () => {
      const ana = await trialUser();
      const bruno = await trialUser();
      const p = await project(ana);
      const other = await project(ana, "Outro projeto");
      const foreign = await project(bruno);
      const chapter = await chapterOf(ana, p);
      const article = await articleOf(ana, p, chapter.id);
      const foreignChapter = await chapterOf(bruno, foreign);
      const otherChapter = await chapterOf(ana, other);

      const reason = async (result: Awaited<ReturnType<typeof node>>) =>
        result.ok ? "ok" : result.reason;
      // No parent, an article as parent, a chapter of another project, of another user.
      expect(await reason(await node(ana, p, { kind: "article", parentId: null }))).toBe(
        "parent_invalid",
      );
      expect(
        await reason(await node(ana, p, { kind: "article", parentId: article.id })),
      ).toBe("parent_invalid");
      expect(
        await reason(await node(ana, p, { kind: "article", parentId: otherChapter.id })),
      ).toBe("parent_invalid");
      expect(
        await reason(
          await node(ana, p, { kind: "article", parentId: foreignChapter.id }),
        ),
      ).toBe("parent_invalid");
      expect(
        await reason(await node(ana, p, { kind: "article", parentId: randomUUID() })),
      ).toBe("parent_invalid");
      // A chapter with a parent; a project that is not the user's.
      expect(
        await reason(await node(ana, p, { kind: "chapter", parentId: chapter.id })),
      ).toBe("parent_invalid");
      expect(await reason(await node(bruno, p))).toBe("not_found");
      expect(await reason(await node(ana, randomUUID()))).toBe("not_found");
    });

    it("US-06: an article may have no designation until the export", async () => {
      const user = await trialUser();
      const p = await project(user);
      const chapter = await chapterOf(user, p);
      const article = await articleOf(user, p, chapter.id, { title: "" });
      expect(article.title).toBe("");
      expect(article.unit).toBe("m2");
    });

    it("US-06.1: a volume needs a thickness; the other units keep none; a chapter has no unit", async () => {
      const user = await trialUser();
      const p = await project(user);
      const chapter = await chapterOf(user, p);

      const volume = await articleOf(user, p, chapter.id, {
        unit: "m3",
        thicknessM: 0.05,
      });
      expect(volume).toMatchObject({ unit: "m3", thicknessM: 0.05 });

      // Three decimals, like the column.
      expect(
        (await articleOf(user, p, chapter.id, { unit: "m3", thicknessM: 0.12345 }))
          .thicknessM,
      ).toBe(0.123);
      // A thickness on a unit that does not use one is dropped, not kept in secret.
      expect(
        await articleOf(user, p, chapter.id, { unit: "m2", thicknessM: 0.2 }),
      ).toMatchObject({ unit: "m2", thicknessM: null });
      // A chapter keeps neither unit nor thickness whatever it is given.
      expect(
        must(await node(user, p, { kind: "chapter", unit: "m3", thicknessM: 1 })).node,
      ).toMatchObject({ unit: null, thicknessM: null });

      for (const bad of [null, 0, -1, 100.5]) {
        await expect(
          node(user, p, {
            kind: "article",
            parentId: chapter.id,
            unit: "m3",
            thicknessM: bad,
          }),
        ).rejects.toThrow();
      }
      await expect(
        node(user, p, {
          kind: "article",
          parentId: chapter.id,
          unit: "km" as unknown as MapUnit,
        }),
      ).rejects.toThrow();
      await expect(
        node(user, p, { kind: "article", parentId: chapter.id, unit: null }),
      ).rejects.toThrow();
      await expect(node(user, p, { code: "x".repeat(25) })).rejects.toThrow();
      await expect(node(user, p, { title: "x".repeat(201) })).rejects.toThrow();
      // The limits themselves are fine.
      expect(
        must(await node(user, p, { code: "x".repeat(24), title: "y".repeat(200) })).node
          .code,
      ).toHaveLength(24);
    });

    it("US-06.1: updating a node replaces its code, designation, unit and thickness", async () => {
      const user = await trialUser();
      const p = await project(user);
      const chapter = await chapterOf(user, p);
      const article = await articleOf(user, p, chapter.id, { code: "1.1", title: "" });

      const renamed = must(
        await map().updateNode({
          userId: user,
          projectId: p,
          nodeId: article.id,
          code: "1.1.A",
          title: "Pavimento em betão betuminoso",
          unit: "m3",
          thicknessM: 0.05,
        }),
      );
      expect(renamed.node).toEqual({
        ...article,
        code: "1.1.A",
        title: "Pavimento em betão betuminoso",
        unit: "m3",
        thicknessM: 0.05,
      });
      // Back to m²: the thickness goes away.
      expect(
        must(
          await map().updateNode({
            userId: user,
            projectId: p,
            nodeId: article.id,
            code: "1.1.A",
            title: "Pavimento",
            unit: "m2",
            thicknessM: 0.05,
          }),
        ).node,
      ).toMatchObject({ unit: "m2", thicknessM: null, title: "Pavimento" });
      // A chapter can be renamed and stays without a unit.
      expect(
        must(
          await map().updateNode({
            userId: user,
            projectId: p,
            nodeId: chapter.id,
            code: "A",
            title: "Pavimentos exteriores",
            unit: "m2",
            thicknessM: 0.3,
          }),
        ).node,
      ).toMatchObject({
        code: "A",
        title: "Pavimentos exteriores",
        unit: null,
        thicknessM: null,
      });

      await expect(
        map().updateNode({
          userId: user,
          projectId: p,
          nodeId: article.id,
          code: "1",
          title: "x",
          unit: "m3",
          thicknessM: null,
        }),
      ).rejects.toThrow();
    });

    it("US-02.6: another user's node, or a node of another project, is 'not found' and nothing changes", async () => {
      const ana = await trialUser();
      const bruno = await trialUser();
      const p = await project(ana);
      const other = await project(ana, "Outro");
      const chapter = await chapterOf(ana, p);
      const article = await articleOf(ana, p, chapter.id, { title: "Betão" });
      const attempt = (userId: string, projectId: string, nodeId: string) => ({
        userId,
        projectId,
        nodeId,
      });

      for (const [userId, projectId] of [
        [bruno, p],
        [ana, other],
        [ana, randomUUID()],
      ] as const) {
        expect(
          await map().updateNode({
            ...attempt(userId, projectId, article.id),
            code: "x",
            title: "Hackeado",
            unit: "m2",
            thicknessM: null,
          }),
        ).toEqual({ ok: false, reason: "not_found" });
        expect(await map().deleteNode(attempt(userId, projectId, article.id))).toEqual({
          ok: false,
          reason: "not_found",
        });
      }
      const after = await map().getMap({ userId: ana, projectId: p });
      expect(after?.nodes.map((n) => n.title).sort()).toEqual(["Betão", "Pavimentos"]);
    });

    it("US-06: a project holds at most 500 chapters and articles", async () => {
      const user = await trialUser();
      const p = await project(user);
      const chapter = await chapterOf(user, p);
      for (let i = 1; i < 500; i += 1) {
        must(
          await node(user, p, {
            kind: "article",
            parentId: chapter.id,
            code: `1.${i}`,
            title: "x",
          }),
        );
      }
      const full = await node(user, p, { kind: "article", parentId: chapter.id });
      expect(full).toEqual({ ok: false, reason: "too_many" });
      // Another project of the same account is not affected.
      const other = await project(user, "Outro");
      expect((await node(user, other)).ok).toBe(true);
    }, 60_000);

    it("US-06.2: an export is recorded for the project that was exported, and only for the user's own", async () => {
      const ana = await trialUser();
      const bruno = await trialUser();
      const p = await project(ana);
      expect(await h().exportCount(p)).toBe(0);
      expect(
        await map().recordExport({
          userId: ana,
          projectId: p,
          articles: 5,
          chapters: 2,
          now: minutes(2),
        }),
      ).toEqual({ ok: true });
      expect(await h().exportCount(p)).toBe(1);
      expect(
        await map().recordExport({
          userId: bruno,
          projectId: p,
          articles: 5,
          chapters: 2,
          now: minutes(2),
        }),
      ).toEqual({ ok: false, reason: "not_found" });
      expect(await h().exportCount(p)).toBe(1);
      await expect(
        map().recordExport({
          userId: ana,
          projectId: p,
          articles: -1,
          chapters: 0,
          now: minutes(2),
        }),
      ).rejects.toThrow();
    });
  });

  inOwnHarness(title("groups"), create, (w) => {
    const { h, queue, ws, trialUser, oneSheet, claimAndFinish } = w;
    const map = () => h().store.map;
    const review = () => h().store.review;

    /** A user with a ready sheet that has `groups` (all pending) and a chapter with an article. */
    const readySheet = async (groups = threeGroups(), trial = 5) => {
      const user = await trialUser(trial);
      const made = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: made.sheet.id, now: T0 });
      await claimAndFinish(made.sheet.id, "ready", minutes(5), {
        elementCount: 5,
        groups,
      });
      const listed = await ws().listSheetGroups({ userId: user, sheetId: made.sheet.id });
      return { user, ...made, groups: listed };
    };

    const setState = async (
      user: string,
      sheetId: string,
      g: SheetGroupRecord | undefined,
      state: ReviewState,
    ) => {
      const result = await review().setGroupState({
        userId: user,
        sheetId,
        groupId: g?.id ?? randomUUID(),
        state,
        now: minutes(10),
      });
      if (!result.ok) throw new Error(`not set: ${result.reason}`);
    };

    const addChapter = async (user: string, projectId: string) => {
      const result = await map().createNode({
        userId: user,
        projectId,
        kind: "chapter",
        parentId: null,
        code: "1",
        title: "Pavimentos",
        unit: null,
        thicknessM: null,
        now: minutes(1),
      });
      if (!result.ok) throw new Error("no chapter");
      return result.node;
    };
    const addArticle = async (
      user: string,
      projectId: string,
      parentId: string,
      unit: MapUnit = "m2",
      thicknessM: number | null = null,
    ) => {
      const result = await map().createNode({
        userId: user,
        projectId,
        kind: "article",
        parentId,
        code: "1.1",
        title: "Pavimento em betão betuminoso",
        unit,
        thicknessM,
        now: minutes(1),
      });
      if (!result.ok) throw new Error(`no article: ${result.reason}`);
      return result.node;
    };

    const assign = (
      user: string,
      sheetId: string,
      g: SheetGroupRecord | undefined,
      articleId: string | null,
    ) =>
      map().assignGroup({
        userId: user,
        sheetId,
        groupId: g?.id ?? randomUUID(),
        articleId,
      });

    /** The map's view of one group. */
    const inMap = async (user: string, projectId: string, groupId: string | undefined) =>
      (await map().getMap({ userId: user, projectId }))?.groups.find(
        (g) => g.id === groupId,
      );

    it("US-06: the map lists the groups of processed sheets with their file, page and the group number of the review page", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const listed = await map().getMap({ userId: user, projectId: project.id });
      expect(listed?.groups).toHaveLength(3);
      // The same order, and the same numbers, as the review page's table.
      expect(listed?.groups.map((g) => g.id)).toEqual(groups.map((g) => g.id));
      expect(listed?.groups.map((g) => g.groupNo)).toEqual([1, 2, 3]);
      expect(listed?.groups[0]).toEqual({
        id: groups[0]?.id,
        sheetId: sheet.id,
        documentId: expect.any(String),
        fileName: "planta.pdf",
        pageNo: 1,
        groupNo: 1,
        kind: "area",
        stroke: "#ff0000",
        fill: null,
        elementCount: 2,
        areaM2: 100,
        perimeterM: 40,
        lengthM: null,
        reviewState: "pending",
        articleId: null,
        needsRecalc: false,
      });
      expect(listed?.groups[2]).toMatchObject({
        kind: "length",
        lengthM: 25,
        areaM2: null,
      });
    });

    it("US-06: a sheet that is not processed, or was given back, has no groups in the map", async () => {
      const { user, project, sheet, groups } = await readySheet();
      // A second page that was only uploaded.
      const second = await ws().finalizeDocument({
        userId: user,
        documentId: (await ws().listDocuments({ userId: user, projectId: project.id }))[0]
          ?.id as string,
        pageCount: 1,
        sheets: [page(1)],
        now: minutes(2),
      });
      expect(second.ok).toBe(true);
      const before = await map().getMap({ userId: user, projectId: project.id });
      expect(before?.groups).toHaveLength(3);

      // Giving the sheet back (no group confirmed) takes its groups out of the map.
      expect(
        await review().returnSheet({ userId: user, sheetId: sheet.id, now: minutes(11) }),
      ).toMatchObject({ ok: true });
      const after = await map().getMap({ userId: user, projectId: project.id });
      expect(after?.groups).toEqual([]);
      expect(groups).toHaveLength(3);
    });

    it("US-03.3: a sheet whose scale changed after it was measured is flagged for recalculation", async () => {
      const { user, project, sheet } = await readySheet();
      await ws().setSheetScale({
        userId: user,
        sheetId: sheet.id,
        ratio: 200,
        now: minutes(12),
      });
      const listed = await map().getMap({ userId: user, projectId: project.id });
      expect(listed?.groups.every((g) => g.needsRecalc)).toBe(true);
    });

    it("US-06.1: two confirmed groups go into one article", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const article = await addArticle(user, project.id, chapter.id);
      await setState(user, sheet.id, groups[0], "confirmed");
      await setState(user, sheet.id, groups[1], "confirmed");

      const first = await assign(user, sheet.id, groups[0], article.id);
      expect(first).toEqual({
        ok: true,
        changed: true,
        previousArticleId: null,
        article: { unit: "m2", hasThickness: false },
      });
      await assign(user, sheet.id, groups[1], article.id);
      expect((await inMap(user, project.id, groups[0]?.id))?.articleId).toBe(article.id);
      expect((await inMap(user, project.id, groups[1]?.id))?.articleId).toBe(article.id);
      expect((await inMap(user, project.id, groups[2]?.id))?.articleId).toBeNull();
    });

    it("US-06.1: the answer says what the article measures in, for the event", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const volume = await addArticle(user, project.id, chapter.id, "m3", 0.05);
      await setState(user, sheet.id, groups[0], "confirmed");
      expect(await assign(user, sheet.id, groups[0], volume.id)).toMatchObject({
        ok: true,
        article: { unit: "m3", hasThickness: true },
      });
    });

    it("US-06: only a confirmed group goes in an article (not a pending or a rejected one)", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const article = await addArticle(user, project.id, chapter.id);
      expect(await assign(user, sheet.id, groups[0], article.id)).toEqual({
        ok: false,
        reason: "not_confirmed",
      });
      await setState(user, sheet.id, groups[0], "rejected");
      expect(await assign(user, sheet.id, groups[0], article.id)).toEqual({
        ok: false,
        reason: "not_confirmed",
      });
      expect((await inMap(user, project.id, groups[0]?.id))?.articleId).toBeNull();
    });

    it("US-06: a group that is assigned and then rejected stays in the map, with its state", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const article = await addArticle(user, project.id, chapter.id);
      await setState(user, sheet.id, groups[0], "confirmed");
      await assign(user, sheet.id, groups[0], article.id);
      await setState(user, sheet.id, groups[0], "rejected");
      expect(await inMap(user, project.id, groups[0]?.id)).toMatchObject({
        articleId: article.id,
        reviewState: "rejected",
      });
      // A rejected group can always be taken out.
      expect(await assign(user, sheet.id, groups[0], null)).toMatchObject({
        ok: true,
        changed: true,
        previousArticleId: article.id,
        article: null,
      });
    });

    it("US-06.4: assigning a group to another article moves it, it is never in two", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const a = await addArticle(user, project.id, chapter.id);
      const b = await addArticle(user, project.id, chapter.id);
      await setState(user, sheet.id, groups[0], "confirmed");
      await assign(user, sheet.id, groups[0], a.id);

      expect(await assign(user, sheet.id, groups[0], b.id)).toMatchObject({
        ok: true,
        changed: true,
        previousArticleId: a.id,
      });
      const listed = await map().getMap({ userId: user, projectId: project.id });
      expect(listed?.groups.filter((g) => g.articleId === a.id)).toHaveLength(0);
      expect(listed?.groups.filter((g) => g.articleId === b.id)).toHaveLength(1);
      // The article it is already in is not a change.
      expect(await assign(user, sheet.id, groups[0], b.id)).toMatchObject({
        ok: true,
        changed: false,
        previousArticleId: b.id,
      });
    });

    it("US-06: taking a group out of the map frees it; taking out a free group changes nothing", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const article = await addArticle(user, project.id, chapter.id);
      await setState(user, sheet.id, groups[0], "confirmed");
      await assign(user, sheet.id, groups[0], article.id);

      expect(await assign(user, sheet.id, groups[0], null)).toEqual({
        ok: true,
        changed: true,
        previousArticleId: article.id,
        article: null,
      });
      expect(await assign(user, sheet.id, groups[0], null)).toMatchObject({
        ok: true,
        changed: false,
        previousArticleId: null,
      });
      expect((await inMap(user, project.id, groups[0]?.id))?.articleId).toBeNull();
    });

    it("US-06: a line goes only in an article in metres, and an article with a line cannot become m² or m³", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const squares = await addArticle(user, project.id, chapter.id, "m2");
      const metres = await addArticle(user, project.id, chapter.id, "m");
      const line = groups[2];
      await setState(user, sheet.id, line, "confirmed");

      expect(await assign(user, sheet.id, line, squares.id)).toEqual({
        ok: false,
        reason: "incompatible_unit",
      });
      expect(await assign(user, sheet.id, line, metres.id)).toMatchObject({ ok: true });

      const base = {
        userId: user,
        projectId: project.id,
        nodeId: metres.id,
        code: "1.2",
        title: "Lancil",
        thicknessM: null,
      };
      expect(await map().updateNode({ ...base, unit: "m2" })).toEqual({
        ok: false,
        reason: "incompatible_groups",
      });
      expect(await map().updateNode({ ...base, unit: "m3", thicknessM: 0.1 })).toEqual({
        ok: false,
        reason: "incompatible_groups",
      });
      expect(await map().updateNode({ ...base, unit: "m" })).toMatchObject({ ok: true });

      // An area is measured in all three: its perimeter in metres, its area, a volume.
      await setState(user, sheet.id, groups[0], "confirmed");
      const flexible = await addArticle(user, project.id, chapter.id, "m2");
      await assign(user, sheet.id, groups[0], flexible.id);
      for (const unit of ["m", "m2"] as const) {
        expect(
          await map().updateNode({ ...base, nodeId: flexible.id, unit }),
        ).toMatchObject({ ok: true });
      }
    });

    it("US-02.6: another user's group or article, or one of another project, is 'not found'", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const bruno = await trialUser();
      const chapter = await addChapter(user, project.id);
      const article = await addArticle(user, project.id, chapter.id);
      await setState(user, sheet.id, groups[0], "confirmed");

      // Another user acts on the sheet, or on the article of someone else.
      expect(await assign(bruno, sheet.id, groups[0], article.id)).toEqual({
        ok: false,
        reason: "not_found",
      });
      expect(await assign(bruno, sheet.id, groups[0], null)).toEqual({
        ok: false,
        reason: "not_found",
      });
      // A group id that is not in this sheet.
      expect(await assign(user, sheet.id, undefined, article.id)).toEqual({
        ok: false,
        reason: "not_found",
      });
      // An article that does not exist, of another project, of another user.
      const otherProject = (
        await ws().createProject({ userId: user, name: "Outro", now: T0 })
      ).id;
      const otherChapter = await addChapter(user, otherProject);
      const otherArticle = await addArticle(user, otherProject, otherChapter.id);
      const foreignProject = (
        await ws().createProject({ userId: bruno, name: "Dele", now: T0 })
      ).id;
      const foreignChapter = await addChapter(bruno, foreignProject);
      const foreignArticle = await addArticle(bruno, foreignProject, foreignChapter.id);
      for (const articleId of [
        randomUUID(),
        otherArticle.id,
        foreignArticle.id,
        chapter.id,
      ]) {
        expect(await assign(user, sheet.id, groups[0], articleId)).toEqual({
          ok: false,
          reason: "article_not_found",
        });
      }
      expect((await inMap(user, project.id, groups[0]?.id))?.articleId).toBeNull();
    });

    it("US-06: a sheet that is being processed again takes no new group, but groups can be taken out", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const article = await addArticle(user, project.id, chapter.id);
      await setState(user, sheet.id, groups[0], "confirmed");
      await setState(user, sheet.id, groups[1], "confirmed");
      await assign(user, sheet.id, groups[0], article.id);

      // Processing it again (free: it was paid for) puts it back in the queue.
      expect(
        (await queue().submit({ userId: user, sheetId: sheet.id, now: minutes(20) })).ok,
      ).toBe(true);
      expect(await assign(user, sheet.id, groups[1], article.id)).toEqual({
        ok: false,
        reason: "not_assignable",
      });
      expect(await assign(user, sheet.id, groups[0], null)).toMatchObject({
        ok: true,
        changed: true,
      });
    });

    it("US-06: processing a sheet again replaces its groups, and with them their place in the map", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const article = await addArticle(user, project.id, chapter.id);
      await setState(user, sheet.id, groups[0], "confirmed");
      await assign(user, sheet.id, groups[0], article.id);

      await queue().submit({ userId: user, sheetId: sheet.id, now: minutes(20) });
      await claimAndFinish(sheet.id, "ready", minutes(25), {
        elementCount: 5,
        groups: threeGroups(),
      });
      const listed = await map().getMap({ userId: user, projectId: project.id });
      expect(listed?.groups).toHaveLength(3);
      expect(listed?.groups.every((g) => g.articleId === null)).toBe(true);
      expect(listed?.groups.every((g) => g.reviewState === "pending")).toBe(true);
      // The article is still there.
      expect(listed?.nodes.map((n) => n.id)).toContain(article.id);
    });

    it("US-06: deleting an article frees its groups; deleting a chapter takes its articles along and frees theirs", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const a = await addArticle(user, project.id, chapter.id);
      const b = await addArticle(user, project.id, chapter.id);
      await setState(user, sheet.id, groups[0], "confirmed");
      await setState(user, sheet.id, groups[1], "confirmed");
      await assign(user, sheet.id, groups[0], a.id);
      await assign(user, sheet.id, groups[1], b.id);

      expect(
        await map().deleteNode({ userId: user, projectId: project.id, nodeId: a.id }),
      ).toEqual({ ok: true, articles: 1, unassigned: 1 });
      let listed = await map().getMap({ userId: user, projectId: project.id });
      expect(listed?.nodes.map((n) => n.id).sort()).toEqual([chapter.id, b.id].sort());
      expect(listed?.groups.find((g) => g.id === groups[0]?.id)?.articleId).toBeNull();
      // The group and its review are still there.
      expect(listed?.groups.find((g) => g.id === groups[0]?.id)?.reviewState).toBe(
        "confirmed",
      );

      expect(
        await map().deleteNode({
          userId: user,
          projectId: project.id,
          nodeId: chapter.id,
        }),
      ).toEqual({ ok: true, articles: 1, unassigned: 1 });
      listed = await map().getMap({ userId: user, projectId: project.id });
      expect(listed?.nodes).toEqual([]);
      expect(listed?.groups).toHaveLength(3);
      expect(listed?.groups.every((g) => g.articleId === null)).toBe(true);
    });

    it("US-02.5: deleting the project removes its map", async () => {
      const { user, project, sheet, groups } = await readySheet();
      const chapter = await addChapter(user, project.id);
      const article = await addArticle(user, project.id, chapter.id);
      await setState(user, sheet.id, groups[0], "confirmed");
      await assign(user, sheet.id, groups[0], article.id);
      expect(await ws().deleteProject({ userId: user, projectId: project.id })).toBe(
        true,
      );
      expect(await map().getMap({ userId: user, projectId: project.id })).toBeNull();
      expect(
        await map().deleteNode({
          userId: user,
          projectId: project.id,
          nodeId: article.id,
        }),
      ).toEqual({ ok: false, reason: "not_found" });
    });
  });
}
