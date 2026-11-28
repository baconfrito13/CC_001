import { z } from "zod";
import type { SessionUser } from "@/lib/auth/types";
import { errorCode, type Logger, logger } from "@/lib/core/logger";
import { problem, zodErrors } from "@/lib/core/problem";
import { MAX_MAP_CODE, MAX_MAP_TITLE } from "@/lib/data/types";
import { authorize } from "@/lib/documents/handlers";
import { readJsonBody } from "@/lib/http";
import type { MapService } from "./service";

/**
 * Routes of the quantity map (docs/04-architecture.md section 6):
 *   POST   /api/projects/:id/map/nodes           a chapter, or an article under a chapter
 *   PATCH  /api/projects/:id/map/nodes/:nodeId   code, designation, unit, thickness
 *   DELETE /api/projects/:id/map/nodes/:nodeId   a chapter (with its articles) or an article
 *   PUT    /api/sheets/:id/groups/:groupId/article   put a confirmed group in an article, or out
 *   POST   /api/projects/:id/export              the .xlsx
 * Same shape as the other handlers: same origin for writes (403), a signed-in user (401), valid
 * ids (404), a validated body (400), the service, a small JSON answer. A project, node, sheet or
 * group that is not the caller's is a 404, the same as one that does not exist.
 */

export interface MapHandlerDeps {
  map: () => Promise<MapService>;
  user: (request: Request) => Promise<SessionUser | null>;
  log: Logger;
}

async function defaultDeps(): Promise<MapHandlerDeps> {
  // Imported here so tests of the handlers never load the server-only modules.
  const [{ getMapService }, { userFromRequest }] = await Promise.all([
    import("./context"),
    import("@/lib/auth"),
  ]);
  return { map: getMapService, user: userFromRequest, log: logger };
}

const BODY_LIMIT = 2_000;
const uuid = z.uuid();
const validId = (value: string) => uuid.safeParse(value).success;
const noStore = { "Cache-Control": "no-store" };

const limited = (seconds: number) =>
  problem(429, "rate_limited", { headers: { "Retry-After": String(seconds) } });

const conflict = (
  reason: string,
  extra: Record<string, string | number | boolean> = {},
) => problem(409, "conflict", { extra: { reason, ...extra } });

/** A field of the body that the rules refuse: its name and the rule, never its value. */
const invalidField = (path: string, message: string) =>
  problem(400, "invalid_request", { errors: [{ path, message }] });

function failed(deps: MapHandlerDeps, route: string, error: unknown): Response {
  deps.log.error("map_request_failed", { route, error_code: errorCode(error) });
  return problem(500, "internal");
}

async function bodyOf(request: Request) {
  const body = await readJsonBody(request, BODY_LIMIT);
  if (body.ok) return { ok: true as const, data: body.data };
  const code =
    body.status === 413
      ? "payload_too_large"
      : body.status === 415
        ? "unsupported_media_type"
        : "invalid_request";
  return { ok: false as const, response: problem(body.status, code) };
}

const FIELD_NAMES = {
  title: "title",
  code: "code",
  unit: "unit",
  thickness: "thicknessM",
} as const;

const unit = z.enum(["m", "m2", "m3"]);
const code = z.string().max(MAX_MAP_CODE);
const title = z.string().max(MAX_MAP_TITLE);
const thickness = z.number().finite().nullable();

const CreateSchema = z.strictObject({
  kind: z.enum(["chapter", "article"]),
  parentId: z.uuid().nullable().optional(),
  code: code.optional(),
  title: title.optional(),
  unit: unit.optional(),
  thicknessM: thickness.optional(),
});

/** POST /api/projects/:id/map/nodes */
export async function handleCreateNode(
  request: Request,
  projectId: string,
  overrides: Partial<MapHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  if (!validId(projectId)) return problem(404, "not_found");
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = CreateSchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  const {
    kind,
    parentId,
    code: codeValue,
    title: titleValue,
    unit: unitValue,
  } = parsed.data;
  try {
    const result = await (await deps.map()).createNode({
      userId: auth.user.id,
      projectId,
      kind,
      ...(parentId === undefined ? {} : { parentId }),
      ...(codeValue === undefined ? {} : { code: codeValue }),
      ...(titleValue === undefined ? {} : { title: titleValue }),
      ...(unitValue === undefined ? {} : { unit: unitValue }),
      ...(parsed.data.thicknessM === undefined
        ? {}
        : { thicknessM: parsed.data.thicknessM }),
    });
    if (result.ok) {
      return Response.json({ node: result.node }, { status: 201, headers: noStore });
    }
    switch (result.reason) {
      case "rate_limited":
        return limited(result.retryAfterSeconds);
      case "invalid":
        return invalidField(FIELD_NAMES[result.field], "invalid");
      case "parent_invalid":
        return invalidField("parentId", "must be a chapter of this project");
      case "too_many":
        return conflict("too_many");
      default:
        return problem(404, "not_found");
    }
  } catch (error) {
    return failed(deps, "/api/projects/:id/map/nodes", error);
  }
}

const UpdateSchema = z
  .strictObject({
    code: code.optional(),
    title: title.optional(),
    unit: unit.optional(),
    thicknessM: thickness.optional(),
  })
  .refine((fields) => Object.keys(fields).length > 0, { message: "nothing to change" });

/** PATCH /api/projects/:id/map/nodes/:nodeId */
export async function handleUpdateNode(
  request: Request,
  projectId: string,
  nodeId: string,
  overrides: Partial<MapHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  if (!validId(projectId) || !validId(nodeId)) return problem(404, "not_found");
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = UpdateSchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.map()).updateNode({
      userId: auth.user.id,
      projectId,
      nodeId,
      patch: {
        ...(parsed.data.code === undefined ? {} : { code: parsed.data.code }),
        ...(parsed.data.title === undefined ? {} : { title: parsed.data.title }),
        ...(parsed.data.unit === undefined ? {} : { unit: parsed.data.unit }),
        ...(parsed.data.thicknessM === undefined
          ? {}
          : { thicknessM: parsed.data.thicknessM }),
      },
    });
    if (result.ok) return Response.json({ node: result.node }, { headers: noStore });
    switch (result.reason) {
      case "rate_limited":
        return limited(result.retryAfterSeconds);
      case "invalid":
        return invalidField(FIELD_NAMES[result.field], "invalid");
      case "incompatible_groups":
        return conflict("incompatible_groups");
      default:
        return problem(404, "not_found");
    }
  } catch (error) {
    return failed(deps, "/api/projects/:id/map/nodes/:nodeId", error);
  }
}

/** DELETE /api/projects/:id/map/nodes/:nodeId */
export async function handleDeleteNode(
  request: Request,
  projectId: string,
  nodeId: string,
  overrides: Partial<MapHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  if (!validId(projectId) || !validId(nodeId)) return problem(404, "not_found");
  try {
    const result = await (await deps.map()).deleteNode({
      userId: auth.user.id,
      projectId,
      nodeId,
    });
    if (result.ok) {
      return Response.json(
        { articles: result.articles, unassigned: result.unassigned },
        { headers: noStore },
      );
    }
    return result.reason === "rate_limited"
      ? limited(result.retryAfterSeconds)
      : problem(404, "not_found");
  } catch (error) {
    return failed(deps, "/api/projects/:id/map/nodes/:nodeId", error);
  }
}

const AssignSchema = z.strictObject({ articleId: z.uuid().nullable() });

/** PUT /api/sheets/:id/groups/:groupId/article */
export async function handleAssignGroup(
  request: Request,
  sheetId: string,
  groupId: string,
  overrides: Partial<MapHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  if (!validId(sheetId) || !validId(groupId)) return problem(404, "not_found");
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = AssignSchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.map()).assign({
      userId: auth.user.id,
      sheetId,
      groupId,
      articleId: parsed.data.articleId,
    });
    if (result.ok) {
      return Response.json(
        { groupId: result.groupId, articleId: result.articleId },
        { headers: noStore },
      );
    }
    switch (result.reason) {
      case "rate_limited":
        return limited(result.retryAfterSeconds);
      case "not_confirmed":
      case "incompatible_unit":
      case "not_assignable":
        return conflict(result.reason);
      default:
        return problem(404, "not_found");
    }
  } catch (error) {
    return failed(deps, "/api/sheets/:id/groups/:groupId/article", error);
  }
}

const ExportSchema = z.strictObject({ locale: z.enum(["en", "pt"]).optional() });

/** POST /api/projects/:id/export */
export async function handleExport(
  request: Request,
  projectId: string,
  overrides: Partial<MapHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  if (!validId(projectId)) return problem(404, "not_found");
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = ExportSchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.map()).exportWorkbook({
      userId: auth.user.id,
      projectId,
      locale: parsed.data.locale ?? "pt",
    });
    if (result.ok) {
      return new Response(result.bytes as BodyInit, {
        headers: {
          "Content-Type": result.contentType,
          // The name is ASCII by construction (slugOf), so it needs no quoting beyond this.
          "Content-Disposition": `attachment; filename="${result.fileName}"`,
          "Content-Length": String(result.bytes.byteLength),
          ...noStore,
        },
      });
    }
    if (result.reason === "rate_limited") return limited(result.retryAfterSeconds);
    if (result.reason === "not_found") return problem(404, "not_found");
    const { blockers } = result;
    const reason = blockers.nothingAssigned
      ? "nothing_assigned"
      : blockers.missingTitles.length > 0
        ? "missing_titles"
        : "stale_scale";
    return conflict(reason, {
      nothingAssigned: blockers.nothingAssigned,
      missingTitles: blockers.missingTitles.length,
      staleSheets: blockers.staleSheets,
    });
  } catch (error) {
    return failed(deps, "/api/projects/:id/export", error);
  }
}
