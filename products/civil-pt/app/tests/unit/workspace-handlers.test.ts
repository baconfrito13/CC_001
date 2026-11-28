import { describe, expect, it } from "vitest";
import type { SessionUser } from "@/lib/auth/types";
import { createLogger } from "@/lib/core/logger";
import {
  handleAbort,
  handleCreateProject,
  handleDeleteProject,
  handleDownloadUrl,
  handleFinalize,
  handleRegisterUpload,
  handleSetScale,
  type WorkspaceHandlerDeps,
} from "@/lib/documents/handlers";
import { handleMaintenance } from "@/lib/documents/maintenance";
import {
  type DocumentsWorld,
  documentsWorld,
  MINUTE,
  sheetSet,
} from "../support/documents-world";
import { type ProcessingWorld, processingWorld } from "../support/processing-world";

/** The operator's checks, silenced: these tests are about the other steps of the run. */
const quietOps = {
  checkAlerts: async () => [] as never[],
  purgeCounters: async () => 0,
};

const HOST = "rastoplan.test";
const ORIGIN = `https://${HOST}`;

function api(w: DocumentsWorld, userId: string | null): Partial<WorkspaceHandlerDeps> {
  const user: SessionUser | null = userId
    ? { id: userId, email: "x@y.pt", locale: "pt" }
    : null;
  return {
    documents: async () => w.service,
    user: async () => user,
    log: createLogger(() => {}),
  };
}

const call = (
  path: string,
  method: string,
  body?: unknown,
  headers: Record<string, string> = {},
) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: HOST,
      origin: ORIGIN,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined
      ? {}
      : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });

const problem = async (response: Response) => {
  expect(response.headers.get("content-type")).toBe("application/problem+json");
  return (await response.json()) as { status: number; code: string; reason?: string };
};

async function setup() {
  const w = documentsWorld();
  const user = w.newUser();
  const created = await handleCreateProject(
    call("/api/projects", "POST", { name: "Rede" }),
    api(w, user),
  );
  const { id } = (await created.json()) as { id: string };
  return { w, user, projectId: id };
}

describe("401 without a session, on every route", () => {
  it("answers problem+json 401 and does nothing", async () => {
    const w = documentsWorld();
    const none = api(w, null);
    const id = "3f2a1c9e-0000-4000-8000-000000000001";
    const cases: [string, Promise<Response>][] = [
      ["create", handleCreateProject(call("/api/projects", "POST", { name: "x" }), none)],
      ["delete", handleDeleteProject(call(`/api/projects/${id}`, "DELETE"), id, none)],
      [
        "register",
        handleRegisterUpload(
          call(`/api/projects/${id}/documents`, "POST", {
            fileName: "a.pdf",
            sizeBytes: 1,
          }),
          id,
          none,
        ),
      ],
      [
        "finalize",
        handleFinalize(call(`/api/documents/${id}/finalize`, "POST"), id, none),
      ],
      ["abort", handleAbort(call(`/api/documents/${id}/abort`, "POST"), id, none)],
      ["url", handleDownloadUrl(call(`/api/documents/${id}/url`, "GET"), id, none)],
      [
        "scale",
        handleSetScale(call(`/api/sheets/${id}/scale`, "PUT", { ratio: 100 }), id, none),
      ],
    ];
    for (const [name, pending] of cases) {
      const response = await pending;
      expect(response.status, name).toBe(401);
      expect((await problem(response)).code, name).toBe("unauthorized");
    }
    expect(await w.store.workspace.listProjects({ userId: "nobody" })).toEqual([]);
  });
});

describe("403 for another origin, on every write", () => {
  it("refuses before looking at the session", async () => {
    const { w, user, projectId } = await setup();
    const evil = { origin: "https://evil.example" };
    const id = "3f2a1c9e-0000-4000-8000-000000000001";
    for (const [name, response] of [
      [
        "create",
        await handleCreateProject(
          call("/api/projects", "POST", { name: "x" }, evil),
          api(w, user),
        ),
      ],
      [
        "delete",
        await handleDeleteProject(
          call(`/api/projects/${projectId}`, "DELETE", undefined, evil),
          projectId,
          api(w, user),
        ),
      ],
      [
        "register",
        await handleRegisterUpload(
          call(
            `/api/projects/${projectId}/documents`,
            "POST",
            { fileName: "a.pdf", sizeBytes: 1 },
            evil,
          ),
          projectId,
          api(w, user),
        ),
      ],
      [
        "finalize",
        await handleFinalize(
          call(`/api/documents/${id}/finalize`, "POST", undefined, evil),
          id,
          api(w, user),
        ),
      ],
      [
        "abort",
        await handleAbort(
          call(`/api/documents/${id}/abort`, "POST", undefined, evil),
          id,
          api(w, user),
        ),
      ],
      [
        "scale",
        await handleSetScale(
          call(`/api/sheets/${id}/scale`, "PUT", { ratio: 100 }, evil),
          id,
          api(w, user),
        ),
      ],
    ] as const) {
      expect(response.status, name).toBe(403);
    }
    // the project is still there
    expect(
      await w.store.workspace.getProject({ userId: user, projectId }),
    ).not.toBeNull();
  });
});

describe("POST /api/projects", () => {
  it("201 with the id and the name, name trimmed", async () => {
    const w = documentsWorld();
    const user = w.newUser();
    const response = await handleCreateProject(
      call("/api/projects", "POST", { name: "  Rede de águas — Lote 3  " }),
      api(w, user),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ name: "Rede de águas — Lote 3" });
  });

  it("400 for an empty or too long name or extra properties, 415 without JSON, 413 for a big body, 400 for bad JSON", async () => {
    const w = documentsWorld();
    const user = w.newUser();
    const post = (body: unknown, headers?: Record<string, string>) =>
      handleCreateProject(call("/api/projects", "POST", body, headers), api(w, user));
    for (const name of ["", "   ", "x".repeat(121)])
      expect((await post({ name })).status).toBe(400);
    expect((await post({ name: "ok", userId: "someone-else" })).status).toBe(400);
    expect((await post({})).status).toBe(400);
    expect((await post({ name: 5 })).status).toBe(400);
    expect((await post("{broken")).status).toBe(400);
    expect((await post({ name: "x".repeat(5000) })).status).toBe(413);
    const text = new Request(`${ORIGIN}/api/projects`, {
      method: "POST",
      headers: { host: HOST, origin: ORIGIN, "content-type": "text/plain" },
      body: "x",
    });
    expect((await handleCreateProject(text, api(w, user))).status).toBe(415);
    const body = await problem(await post({ name: "" }));
    expect(body.code).toBe("invalid_request");
    expect(await w.store.workspace.listProjects({ userId: user })).toEqual([]);
  });

  it("429 with Retry-After at 60 an hour", async () => {
    const w = documentsWorld({ projectsPerHour: 2 });
    const user = w.newUser();
    for (let i = 0; i < 2; i += 1) {
      expect(
        (
          await handleCreateProject(
            call("/api/projects", "POST", { name: `P${i}` }),
            api(w, user),
          )
        ).status,
      ).toBe(201);
    }
    const limited = await handleCreateProject(
      call("/api/projects", "POST", { name: "P3" }),
      api(w, user),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("the upload routes", () => {
  it("US-02.1: register answers 201 with a signed URL that expires within 10 minutes", async () => {
    const { w, user, projectId } = await setup();
    const response = await handleRegisterUpload(
      call(`/api/projects/${projectId}/documents`, "POST", {
        fileName: "planta-4-folhas.pdf",
        sizeBytes: 18_000_000,
      }),
      projectId,
      api(w, user),
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      documentId: string;
      uploadUrl: string;
      finalizeBy: string;
    };
    expect(body.documentId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.uploadUrl.startsWith("/api/dev/storage/uploads/")).toBe(true);
    expect(new Date(body.finalizeBy).getTime() - w.now.getTime()).toBeLessThanOrEqual(
      10 * MINUTE,
    );
    expect(JSON.stringify(body)).not.toContain("planta");
  });

  it("US-02.3: register answers 422 upload_rejected with the reason, for a .dwg and for 60 MB", async () => {
    const { w, user, projectId } = await setup();
    const register = (fileName: string, sizeBytes: number) =>
      handleRegisterUpload(
        call(`/api/projects/${projectId}/documents`, "POST", { fileName, sizeBytes }),
        projectId,
        api(w, user),
      );
    const dwg = await register("desenho.dwg", 5000);
    expect(dwg.status).toBe(422);
    expect(await problem(dwg)).toMatchObject({ code: "upload_rejected", reason: "type" });
    const big = await register("grande.pdf", 60 * 1024 * 1024);
    expect(big.status).toBe(422);
    expect(await problem(big)).toMatchObject({ code: "upload_rejected", reason: "size" });
    expect((await register("sem-extensao", 10)).status).toBe(422);
    expect((await register("a.pdf", 0)).status).toBe(400);
    expect((await register("", 10)).status).toBe(400);
    expect((await register("a\u0000.pdf", 10)).status).toBe(400);
    expect(
      (await w.store.workspace.listDocuments({ userId: user, projectId })).length,
    ).toBe(0);
  });

  it("US-02.6: another user's project, a missing one and a malformed id are all 404", async () => {
    const { w, projectId } = await setup();
    const intruder = w.newUser();
    for (const id of [
      projectId,
      "3f2a1c9e-0000-4000-8000-000000000001",
      "not-a-uuid",
      "../etc",
    ]) {
      const response = await handleRegisterUpload(
        call(`/api/projects/${id}/documents`, "POST", {
          fileName: "a.pdf",
          sizeBytes: 10,
        }),
        id,
        api(w, intruder),
      );
      expect(response.status, id).toBe(404);
    }
  });

  it("US-02.1/3/4: finalize answers 200 with the sheets (and no storage path), 422 for too many pages, 409 when interrupted", async () => {
    const { w, user, projectId } = await setup();
    const good = await w.upload(user, projectId, {
      fileName: "a.pdf",
      bytes: sheetSet(["ESC. 1/100", null]),
    });
    if (!good.registered.ok) throw new Error("not registered");
    const ok = await handleFinalize(
      call(`/api/documents/${good.registered.documentId}/finalize`, "POST"),
      good.registered.documentId,
      api(w, user),
    );
    expect(ok.status).toBe(200);
    const text = await ok.text();
    expect(text).not.toContain(user);
    expect(text).not.toContain("storage");
    const parsed = JSON.parse(text) as {
      document: {
        fileName: string;
        sheets: { scaleRatio: number | null; scaleSource: string | null }[];
      };
    };
    expect(parsed.document.fileName).toBe("a.pdf");
    expect(parsed.document.sheets.map((s) => [s.scaleRatio, s.scaleSource])).toEqual([
      [100, "detected"],
      [null, null],
    ]);

    const many = await w.upload(user, projectId, {
      fileName: "45.pdf",
      bytes: sheetSet(Array(45).fill(null)),
    });
    if (!many.registered.ok) throw new Error("not registered");
    const refused = await handleFinalize(
      call(`/api/documents/${many.registered.documentId}/finalize`, "POST"),
      many.registered.documentId,
      api(w, user),
    );
    expect(refused.status).toBe(422);
    expect(await problem(refused)).toMatchObject({
      code: "upload_rejected",
      reason: "pages",
    });

    const registered = await w.service.registerUpload({
      userId: user,
      projectId,
      fileName: "nunca.pdf",
      sizeBytes: 100,
    });
    if (!registered.ok) throw new Error("not registered");
    const gone = await handleFinalize(
      call(`/api/documents/${registered.documentId}/finalize`, "POST"),
      registered.documentId,
      api(w, user),
    );
    expect(gone.status).toBe(409);
    expect((await problem(gone)).code).toBe("upload_interrupted");
  });

  it("US-02.4: abort answers 204 (also when there is nothing to abort) and removes the partial object", async () => {
    const { w, user, projectId } = await setup();
    const partial = await w.upload(user, projectId, {
      fileName: "meio.pdf",
      bytes: sheetSet([null]).slice(0, 80),
    });
    if (!partial.registered.ok) throw new Error("not registered");
    const id = partial.registered.documentId;
    expect(
      (await handleAbort(call(`/api/documents/${id}/abort`, "POST"), id, api(w, user)))
        .status,
    ).toBe(204);
    expect(w.storage.has("uploads", partial.path ?? "")).toBe(false);
    expect(
      (await handleAbort(call(`/api/documents/${id}/abort`, "POST"), id, api(w, user)))
        .status,
    ).toBe(204);
    expect(
      (await handleAbort(call("/api/documents/nope/abort", "POST"), "nope", api(w, user)))
        .status,
    ).toBe(404);
  });

  it("US-02.1: the download URL is 200 for the owner, 404 for anybody else and for a document that is not ready", async () => {
    const { w, user, projectId } = await setup();
    const up = await w.upload(user, projectId, {
      fileName: "a.pdf",
      bytes: sheetSet([null]),
    });
    if (!up.registered.ok) throw new Error("not registered");
    const id = up.registered.documentId;
    const get = (who: string) =>
      handleDownloadUrl(call(`/api/documents/${id}/url`, "GET"), id, api(w, who));
    expect((await get(user)).status).toBe(404); // not finalized yet
    await w.service.finalizeUpload({ userId: user, documentId: id });
    const ok = await get(user);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(Object.keys(await ok.json())).toEqual(["url", "expiresAt"]);
    expect((await get(w.newUser())).status).toBe(404);
  });
});

describe("DELETE /api/projects/:id", () => {
  it("US-02.5: 204, then 404; and 404 for another user's project", async () => {
    const { w, user, projectId } = await setup();
    const intruder = w.newUser();
    const del = (who: string) =>
      handleDeleteProject(
        call(`/api/projects/${projectId}`, "DELETE"),
        projectId,
        api(w, who),
      );
    expect((await del(intruder)).status).toBe(404);
    expect((await del(user)).status).toBe(204);
    expect((await del(user)).status).toBe(404);
    expect(
      (await handleDeleteProject(call("/api/projects/x", "DELETE"), "x", api(w, user)))
        .status,
    ).toBe(404);
  });

  it("503 when the files cannot be removed, and the project is kept so the person can try again", async () => {
    const { w, user, projectId } = await setup();
    w.storage.removePrefix = async () => {
      throw new Error("storage unavailable");
    };
    const response = await handleDeleteProject(
      call(`/api/projects/${projectId}`, "DELETE"),
      projectId,
      api(w, user),
    );
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("storage unavailable");
    expect(
      await w.store.workspace.getProject({ userId: user, projectId }),
    ).not.toBeNull();
  });
});

describe("PUT /api/sheets/:id/scale", () => {
  async function sheetOf() {
    const s = await setup();
    const up = await s.w.upload(s.user, s.projectId, {
      fileName: "a.pdf",
      bytes: sheetSet(["ESC. 1/100"]),
    });
    if (!up.registered.ok) throw new Error("not registered");
    const done = await s.w.service.finalizeUpload({
      userId: s.user,
      documentId: up.registered.documentId,
    });
    if (!done.ok) throw new Error("not finalized");
    return { ...s, sheetId: done.document.sheets[0]?.id ?? "" };
  }

  it("US-03.3: 200 with the sheet; a different value is manual", async () => {
    const { w, user, sheetId } = await sheetOf();
    const response = await handleSetScale(
      call(`/api/sheets/${sheetId}/scale`, "PUT", { ratio: 200 }),
      sheetId,
      api(w, user),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      sheet: expect.objectContaining({
        id: sheetId,
        scaleRatio: 200,
        scaleSource: "manual",
        needsRecalc: false,
      }),
    });
  });

  it("US-03.2: 400 for anything outside a whole 1 to 10000, and the stored scale is untouched", async () => {
    const { w, user, sheetId } = await sheetOf();
    for (const ratio of [0, 10_001, 1.5, -5, "abc", "1e3", null, true, [], {}]) {
      const response = await handleSetScale(
        call(`/api/sheets/${sheetId}/scale`, "PUT", { ratio }),
        sheetId,
        api(w, user),
      );
      expect(response.status, JSON.stringify(ratio)).toBe(400);
    }
    expect(
      (
        await handleSetScale(
          call(`/api/sheets/${sheetId}/scale`, "PUT", {}),
          sheetId,
          api(w, user),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await handleSetScale(
          call(`/api/sheets/${sheetId}/scale`, "PUT", { ratio: 100, extra: 1 }),
          sheetId,
          api(w, user),
        )
      ).status,
    ).toBe(400);
    expect(
      (await w.store.workspace.getSheet({ userId: user, sheetId }))?.scaleRatio,
    ).toBe(100);
    // numeric strings are fine: that is what a text field sends
    expect(
      (
        await handleSetScale(
          call(`/api/sheets/${sheetId}/scale`, "PUT", { ratio: "250" }),
          sheetId,
          api(w, user),
        )
      ).status,
    ).toBe(200);
  });

  it("US-02.6: 404 for another user's sheet and for a malformed id", async () => {
    const { w, sheetId, user } = await sheetOf();
    const intruder = w.newUser();
    expect(
      (
        await handleSetScale(
          call(`/api/sheets/${sheetId}/scale`, "PUT", { ratio: 500 }),
          sheetId,
          api(w, intruder),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await handleSetScale(
          call("/api/sheets/zzz/scale", "PUT", { ratio: 500 }),
          "zzz",
          api(w, user),
        )
      ).status,
    ).toBe(404);
    expect(
      (await w.store.workspace.getSheet({ userId: user, sheetId }))?.scaleRatio,
    ).toBe(100);
  });
});

describe("GET /api/cron/maintenance (T-16)", () => {
  const secret = "cron-secret-0123456789abcdef0123456789";
  const run = (
    w: ProcessingWorld,
    headers: Record<string, string>,
    configured: string | null = secret,
  ) =>
    handleMaintenance(new Request(`${ORIGIN}/api/cron/maintenance`, { headers }), {
      documents: async () => w.service,
      processing: async () => ({ service: w.processing, executor: w.executor }),
      billing: async () => ({ expireGraces: async () => 0 }),
      ops: async () => quietOps,
      secret: () => configured ?? undefined,
      log: createLogger(() => {}),
    });

  it("answers 401 without the secret, with a wrong one, and when none is configured (then even the right header is refused)", async () => {
    const w = processingWorld();
    expect((await run(w, {})).status).toBe(401);
    expect((await run(w, { authorization: "Bearer wrong" })).status).toBe(401);
    expect((await run(w, { authorization: secret })).status).toBe(401);
    expect((await run(w, { authorization: `Bearer ${secret}x` })).status).toBe(401);
    expect((await run(w, { authorization: "Bearer " })).status).toBe(401);
    expect((await run(w, { authorization: `Bearer ${secret}` }, null)).status).toBe(401);
    expect((await run(w, { authorization: "Bearer undefined" }, null)).status).toBe(401);
  });

  it("US-02.4: with the secret it removes dead uploads older than 10 minutes and reports how many", async () => {
    const w = processingWorld();
    const user = w.newUser();
    const created = await w.service.createProject({ userId: user, name: "Rede" });
    if (!created.ok) throw new Error("project not created");
    const projectId = created.project.id;
    const dead = await w.upload(user, projectId, {
      fileName: "meio.pdf",
      bytes: sheetSet([null]).slice(0, 90),
    });
    if (!dead.registered.ok) throw new Error("not registered");
    const first = await run(w, { authorization: `Bearer ${secret}` });
    expect(await first.json()).toEqual({
      reapedUploads: 0,
      sweptSheets: 0,
      processedSheets: 0,
      expiredSubscriptions: 0,
      alerts: [],
      purgedCounters: 0,
    });
    w.advance(11 * MINUTE);
    const second = await run(w, { authorization: `Bearer ${secret}` });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({
      reapedUploads: 1,
      sweptSheets: 0,
      processedSheets: 0,
      expiredSubscriptions: 0,
      alerts: [],
      purgedCounters: 0,
    });
    expect(w.storage.has("uploads", dead.path ?? "")).toBe(false);
    expect(await (await run(w, { authorization: `Bearer ${secret}` })).json()).toEqual({
      reapedUploads: 0,
      sweptSheets: 0,
      processedSheets: 0,
      expiredSubscriptions: 0,
      alerts: [],
      purgedCounters: 0,
    });
  });
});
