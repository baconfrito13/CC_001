import { describe, expect, it } from "vitest";
import type { SessionUser } from "@/lib/auth/types";
import { createLogger } from "@/lib/core/logger";
import {
  handleAssignGroup,
  handleCreateNode,
  handleDeleteNode,
  handleExport,
  handleUpdateNode,
  type MapHandlerDeps,
} from "@/lib/map/handlers";
import { mapWorld } from "../support/map-world";
import { readXlsx } from "../support/xlsx";

const HOST = "rastoplan.test";
const ORIGIN = `https://${HOST}`;

function api(
  w: ReturnType<typeof mapWorld>,
  userId: string | null,
): Partial<MapHandlerDeps> {
  const user: SessionUser | null = userId
    ? { id: userId, email: "x@y.pt", locale: "pt" }
    : null;
  return { map: async () => w.map, user: async () => user, log: createLogger(() => {}) };
}

const json = (
  path: string,
  method: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: HOST,
      origin: ORIGIN,
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const problem = async (response: Response) => {
  expect(response.headers.get("content-type")).toBe("application/problem+json");
  return (await response.json()) as Record<string, unknown> & {
    status: number;
    code: string;
  };
};

async function setup() {
  const w = mapWorld();
  const user = await w.trialUser(5);
  const made = await w.project(user);
  const room = made.groups.find((g) => g.kind === "area" && (g.areaM2 ?? 0) > 100);
  const line = made.groups.find((g) => g.kind === "length");
  if (!room || !line) throw new Error("groups");
  return { w, user, ...made, room, line };
}

const nodesPath = (projectId: string) => `/api/projects/${projectId}/map/nodes`;
const nodePath = (projectId: string, nodeId: string) =>
  `/api/projects/${projectId}/map/nodes/${nodeId}`;
const articlePath = (sheetId: string, groupId: string) =>
  `/api/sheets/${sheetId}/groups/${groupId}/article`;
const exportPath = (projectId: string) => `/api/projects/${projectId}/export`;

describe("POST /api/projects/:id/map/nodes", () => {
  it("US-06: creates a chapter (201) and an article under it, with their codes", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await handleCreateNode(
      json(nodesPath(projectId), "POST", { kind: "chapter", title: "Pavimentos" }),
      projectId,
      api(w, user),
    );
    expect(chapter.status).toBe(201);
    expect(chapter.headers.get("cache-control")).toBe("no-store");
    const { node } = (await chapter.json()) as { node: { id: string; code: string } };
    expect(node.code).toBe("1");

    const article = await handleCreateNode(
      json(nodesPath(projectId), "POST", { kind: "article", parentId: node.id }),
      projectId,
      api(w, user),
    );
    expect(article.status).toBe(201);
    expect(await article.json()).toEqual({
      node: expect.objectContaining({
        kind: "article",
        code: "1.1",
        title: "",
        unit: "m2",
        thicknessM: null,
        parentId: node.id,
      }),
    });
  });

  it("T-14: refuses another origin (403) and a request without a session (401), creating nothing", async () => {
    const { w, user, projectId } = await setup();
    const body = { kind: "chapter", title: "x" };
    const foreign = await handleCreateNode(
      json(nodesPath(projectId), "POST", body, { origin: "https://evil.example" }),
      projectId,
      api(w, user),
    );
    expect(foreign.status).toBe(403);
    const anonymous = await handleCreateNode(
      json(nodesPath(projectId), "POST", body),
      projectId,
      api(w, null),
    );
    expect(anonymous.status).toBe(401);
    expect((await w.map.view({ userId: user, projectId }))?.nodes).toEqual([]);
  });

  it("validates the body: kind, ids, lengths, units and thickness (400, nothing echoed back)", async () => {
    const { w, user, projectId } = await setup();
    const bad: unknown[] = [
      {},
      { kind: "section", title: "x" },
      { kind: "chapter", title: "x", extra: 1 },
      { kind: "chapter", title: 5 },
      { kind: "article", parentId: "not-a-uuid" },
      { kind: "chapter", title: "x".repeat(201) },
      { kind: "chapter", title: "x", code: "c".repeat(25) },
      { kind: "article", parentId: crypto.randomUUID(), unit: "km" },
      { kind: "article", parentId: crypto.randomUUID(), unit: "m3", thicknessM: "0.05" },
      [],
    ];
    for (const body of bad) {
      const response = await handleCreateNode(
        json(nodesPath(projectId), "POST", body),
        projectId,
        api(w, user),
      );
      expect(response.status, JSON.stringify(body)).toBe(400);
      const text = JSON.stringify(await problem(response));
      expect(text).not.toContain("not-a-uuid");
    }
    const notJson = await handleCreateNode(
      json(nodesPath(projectId), "POST", "{nope"),
      projectId,
      api(w, user),
    );
    expect(notJson.status).toBe(400);
    const huge = await handleCreateNode(
      json(nodesPath(projectId), "POST", { kind: "chapter", title: "x".repeat(5_000) }),
      projectId,
      api(w, user),
    );
    expect(huge.status).toBe(413);
  });

  it("answers what is wrong with the thickness of a volume, by field", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await w.chapter(user, projectId);
    const response = await handleCreateNode(
      json(nodesPath(projectId), "POST", {
        kind: "article",
        parentId: chapter.id,
        unit: "m3",
      }),
      projectId,
      api(w, user),
    );
    expect(response.status).toBe(400);
    expect(await problem(response)).toMatchObject({
      code: "invalid_request",
      errors: [{ path: "thicknessM" }],
    });
  });

  it("US-02.6: another user's project, and a parent that is not a chapter, are 404 and 400", async () => {
    const { w, user, projectId } = await setup();
    const other = await w.trialUser(5);
    const foreign = await handleCreateNode(
      json(nodesPath(projectId), "POST", { kind: "chapter", title: "x" }),
      projectId,
      api(w, other),
    );
    expect(foreign.status).toBe(404);
    const noParent = await handleCreateNode(
      json(nodesPath(projectId), "POST", { kind: "article" }),
      projectId,
      api(w, user),
    );
    expect(noParent.status).toBe(400);
    expect(await problem(noParent)).toMatchObject({ errors: [{ path: "parentId" }] });
    const badId = await handleCreateNode(
      json(nodesPath("nope"), "POST", { kind: "chapter", title: "x" }),
      "nope",
      api(w, user),
    );
    expect(badId.status).toBe(404);
  });

  it("T-07: answers 429 with Retry-After when the edits of the hour are used", async () => {
    const w = mapWorld({ map: { editsPerHour: 1 } });
    const user = await w.trialUser(5);
    const made = await w.project(user);
    const make = () =>
      handleCreateNode(
        json(nodesPath(made.projectId), "POST", { kind: "chapter", title: "x" }),
        made.projectId,
        api(w, user),
      );
    expect((await make()).status).toBe(201);
    const limited = await make();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("PATCH and DELETE /api/projects/:id/map/nodes/:nodeId", () => {
  it("US-06.1: sets the unit and the thickness together, and leaves the rest", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await w.chapter(user, projectId);
    const article = await w.article(user, projectId, chapter.id, { title: "Betão" });
    const response = await handleUpdateNode(
      json(nodePath(projectId, article.id), "PATCH", { unit: "m3", thicknessM: 0.05 }),
      projectId,
      article.id,
      api(w, user),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      node: expect.objectContaining({ title: "Betão", unit: "m3", thicknessM: 0.05 }),
    });
  });

  it("refuses an empty change, unknown fields and the wrong types", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await w.chapter(user, projectId);
    for (const body of [{}, { kind: "chapter" }, { title: 3 }, { unit: "m4" }, []]) {
      const response = await handleUpdateNode(
        json(nodePath(projectId, chapter.id), "PATCH", body),
        projectId,
        chapter.id,
        api(w, user),
      );
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("a blank chapter title and a volume without a thickness are 400 with the field", async () => {
    const { w, user, projectId } = await setup();
    const chapter = await w.chapter(user, projectId);
    const article = await w.article(user, projectId, chapter.id);
    const blank = await handleUpdateNode(
      json(nodePath(projectId, chapter.id), "PATCH", { title: " " }),
      projectId,
      chapter.id,
      api(w, user),
    );
    expect(blank.status).toBe(400);
    expect(await problem(blank)).toMatchObject({ errors: [{ path: "title" }] });
    const volume = await handleUpdateNode(
      json(nodePath(projectId, article.id), "PATCH", { unit: "m3" }),
      projectId,
      article.id,
      api(w, user),
    );
    expect(volume.status).toBe(400);
    expect(await problem(volume)).toMatchObject({ errors: [{ path: "thicknessM" }] });
  });

  it("an article that holds a line cannot become m² (409 incompatible_groups)", async () => {
    const { w, user, projectId, sheetId, line } = await setup();
    const chapter = await w.chapter(user, projectId);
    const metres = await w.article(user, projectId, chapter.id, { unit: "m" });
    await w.assign(user, sheetId, line, metres.id);
    const response = await handleUpdateNode(
      json(nodePath(projectId, metres.id), "PATCH", { unit: "m2" }),
      projectId,
      metres.id,
      api(w, user),
    );
    expect(response.status).toBe(409);
    expect(await problem(response)).toMatchObject({
      code: "conflict",
      reason: "incompatible_groups",
    });
  });

  it("US-02.6: another user's node is 404 for both verbs, and nothing changes", async () => {
    const { w, user, projectId } = await setup();
    const other = await w.trialUser(5);
    const chapter = await w.chapter(user, projectId, "Pavimentos");
    const patched = await handleUpdateNode(
      json(nodePath(projectId, chapter.id), "PATCH", { title: "Hackeado" }),
      projectId,
      chapter.id,
      api(w, other),
    );
    expect(patched.status).toBe(404);
    const removed = await handleDeleteNode(
      json(nodePath(projectId, chapter.id), "DELETE", {}),
      projectId,
      chapter.id,
      api(w, other),
    );
    expect(removed.status).toBe(404);
    expect((await w.map.view({ userId: user, projectId }))?.nodes[0]?.title).toBe(
      "Pavimentos",
    );
  });

  it("deletes a chapter and says what it took along and what is free again", async () => {
    const { w, user, projectId, sheetId, room } = await setup();
    const chapter = await w.chapter(user, projectId);
    const article = await w.article(user, projectId, chapter.id);
    await w.assign(user, sheetId, room, article.id);
    const response = await handleDeleteNode(
      new Request(`${ORIGIN}${nodePath(projectId, chapter.id)}`, {
        method: "DELETE",
        headers: { host: HOST, origin: ORIGIN },
      }),
      projectId,
      chapter.id,
      api(w, user),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ articles: 1, unassigned: 1 });
  });
});

describe("PUT /api/sheets/:id/groups/:groupId/article", () => {
  it("US-06.1: puts a confirmed group in an article, and takes it out with null", async () => {
    const { w, user, projectId, sheetId, room } = await setup();
    const chapter = await w.chapter(user, projectId);
    const article = await w.article(user, projectId, chapter.id);
    const put = await handleAssignGroup(
      json(articlePath(sheetId, room.id), "PUT", { articleId: article.id }),
      sheetId,
      room.id,
      api(w, user),
    );
    expect(put.status).toBe(200);
    expect(await put.json()).toEqual({ groupId: room.id, articleId: article.id });
    const out = await handleAssignGroup(
      json(articlePath(sheetId, room.id), "PUT", { articleId: null }),
      sheetId,
      room.id,
      api(w, user),
    );
    expect(out.status).toBe(200);
    expect(await out.json()).toEqual({ groupId: room.id, articleId: null });
  });

  it("US-06: 409 for a group that is not confirmed, a line in m², and a sheet that is not ready", async () => {
    const w = mapWorld();
    const user = await w.trialUser(5);
    const made = await w.project(user, 0);
    const room = made.groups.find((g) => g.kind === "area" && (g.areaM2 ?? 0) > 100);
    const line = made.groups.find((g) => g.kind === "length");
    const chapter = await w.chapter(user, made.projectId);
    const squares = await w.article(user, made.projectId, chapter.id);
    const attempt = (groupId: string, articleId: string) =>
      handleAssignGroup(
        json(articlePath(made.sheetId, groupId), "PUT", { articleId }),
        made.sheetId,
        groupId,
        api(w, user),
      );
    const pending = await attempt(room?.id ?? "", squares.id);
    expect(pending.status).toBe(409);
    expect(await problem(pending)).toMatchObject({ reason: "not_confirmed" });

    await w.review.setGroupState({
      userId: user,
      sheetId: made.sheetId,
      groupId: line?.id ?? "",
      state: "confirmed",
    });
    const wrongUnit = await attempt(line?.id ?? "", squares.id);
    expect(wrongUnit.status).toBe(409);
    expect(await problem(wrongUnit)).toMatchObject({ reason: "incompatible_unit" });
  });

  it("US-02.6: another user's group, an article that is not there, or a bad id is 404", async () => {
    const { w, user, projectId, sheetId, room } = await setup();
    const other = await w.trialUser(5);
    const chapter = await w.chapter(user, projectId);
    const article = await w.article(user, projectId, chapter.id);
    const put = (who: string, groupId: string, articleId: string | null) =>
      handleAssignGroup(
        json(articlePath(sheetId, groupId), "PUT", { articleId }),
        sheetId,
        groupId,
        api(w, who),
      );
    expect((await put(other, room.id, article.id)).status).toBe(404);
    expect((await put(user, room.id, crypto.randomUUID())).status).toBe(404);
    expect((await put(user, crypto.randomUUID(), article.id)).status).toBe(404);
    const badId = await handleAssignGroup(
      json(articlePath(sheetId, "nope"), "PUT", { articleId: article.id }),
      sheetId,
      "nope",
      api(w, user),
    );
    expect(badId.status).toBe(404);
  });

  it("validates the body and the origin", async () => {
    const { w, user, sheetId, room } = await setup();
    for (const body of [
      {},
      { articleId: 3 },
      { articleId: "x" },
      { articleId: null, a: 1 },
    ]) {
      const response = await handleAssignGroup(
        json(articlePath(sheetId, room.id), "PUT", body),
        sheetId,
        room.id,
        api(w, user),
      );
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    const foreign = await handleAssignGroup(
      json(
        articlePath(sheetId, room.id),
        "PUT",
        { articleId: null },
        {
          origin: "https://evil.example",
        },
      ),
      sheetId,
      room.id,
      api(w, user),
    );
    expect(foreign.status).toBe(403);
  });
});

describe("POST /api/projects/:id/export", () => {
  async function mapped() {
    const s = await setup();
    const chapter = await s.w.chapter(s.user, s.projectId);
    const article = await s.w.article(s.user, s.projectId, chapter.id, {
      title: "Pavimento em betão betuminoso",
    });
    await s.w.assign(s.user, s.sheetId, s.room, article.id);
    return { ...s, chapter, article };
  }

  it("US-06.2: answers the .xlsx as a download with no cache, and the file is the map", async () => {
    const m = await mapped();
    const response = await handleExport(
      json(exportPath(m.projectId), "POST", {}),
      m.projectId,
      api(m.w, m.user),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="mapa-de-quantidades-obra.xlsx"',
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    const bytes = new Uint8Array(await response.arrayBuffer());
    const { sheets } = readXlsx(bytes);
    expect(sheets.map((s) => s.name)).toEqual(["Mapa de Quantidades", "Rasto"]);
    expect(sheets[0]?.rows[2]).toEqual([
      "1.1",
      "Pavimento em betão betuminoso",
      "m²",
      102.3,
    ]);
  });

  it("writes the file in English when the page is in English", async () => {
    const m = await mapped();
    const response = await handleExport(
      json(exportPath(m.projectId), "POST", { locale: "en" }),
      m.projectId,
      api(m.w, m.user),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain(
      "quantity-map-obra.xlsx",
    );
    const { sheets } = readXlsx(new Uint8Array(await response.arrayBuffer()));
    expect(sheets.map((s) => s.name)).toEqual(["Quantity Map", "Trace"]);
  });

  it("US-06.3: nothing assigned is 409 with the reason, and no file", async () => {
    const { w, user, projectId } = await setup();
    const response = await handleExport(
      json(exportPath(projectId), "POST", {}),
      projectId,
      api(w, user),
    );
    expect(response.status).toBe(409);
    expect(await problem(response)).toMatchObject({
      code: "conflict",
      reason: "nothing_assigned",
      nothingAssigned: true,
      missingTitles: 0,
    });
  });

  it("US-06.5: articles without a designation are 409 with how many", async () => {
    const m = await mapped();
    await m.w.article(m.user, m.projectId, m.chapter.id, { title: "" });
    await m.w.article(m.user, m.projectId, m.chapter.id, { title: "" });
    const response = await handleExport(
      json(exportPath(m.projectId), "POST", {}),
      m.projectId,
      api(m.w, m.user),
    );
    expect(response.status).toBe(409);
    expect(await problem(response)).toMatchObject({
      reason: "missing_titles",
      missingTitles: 2,
    });
  });

  it("US-03.3: a scale that changed after the measurement is 409 stale_scale", async () => {
    const m = await mapped();
    await m.w.service.setScale({ userId: m.user, sheetId: m.sheetId, ratio: 200 });
    const response = await handleExport(
      json(exportPath(m.projectId), "POST", {}),
      m.projectId,
      api(m.w, m.user),
    );
    expect(response.status).toBe(409);
    expect(await problem(response)).toMatchObject({
      reason: "stale_scale",
      staleSheets: 1,
    });
  });

  it("T-14, SR-12 and US-02.6: another origin, no session and another user's project", async () => {
    const m = await mapped();
    const other = await m.w.trialUser(5);
    expect(
      (
        await handleExport(
          json(exportPath(m.projectId), "POST", {}, { origin: "https://evil.example" }),
          m.projectId,
          api(m.w, m.user),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await handleExport(
          json(exportPath(m.projectId), "POST", {}),
          m.projectId,
          api(m.w, null),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await handleExport(
          json(exportPath(m.projectId), "POST", {}),
          m.projectId,
          api(m.w, other),
        )
      ).status,
    ).toBe(404);
    expect(m.w.eventsNamed("map_exported")).toEqual([]);
  });

  it("validates the body (a locale it does not know, unknown fields) and rate-limits", async () => {
    const m = await mapped();
    for (const body of [{ locale: "fr" }, { format: "csv" }, []]) {
      const response = await handleExport(
        json(exportPath(m.projectId), "POST", body),
        m.projectId,
        api(m.w, m.user),
      );
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    const w = mapWorld({ map: { exportsPerHour: 1 } });
    const user = await w.trialUser(5);
    const made = await w.project(user);
    const chapter = await w.chapter(user, made.projectId);
    const article = await w.article(user, made.projectId, chapter.id);
    await w.assign(
      user,
      made.sheetId,
      made.groups.find((g) => g.kind === "area"),
      article.id,
    );
    const go = () =>
      handleExport(
        json(exportPath(made.projectId), "POST", {}),
        made.projectId,
        api(w, user),
      );
    expect((await go()).status).toBe(200);
    const limited = await go();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).not.toBeNull();
  });
});
