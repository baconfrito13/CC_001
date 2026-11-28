import { z } from "zod";
import type { SessionUser } from "@/lib/auth/types";
import { errorCode, type Logger, logger } from "@/lib/core/logger";
import { problem, zodErrors } from "@/lib/core/problem";
import { authorize } from "@/lib/documents/handlers";
import { readJsonBody } from "@/lib/http";
import type { ReviewService } from "./service";

/**
 * Routes of the review (docs/04-architecture.md section 6):
 *   PUT  /api/sheets/:id/groups/:groupId/review   accept, reject or reset a group
 *   POST /api/sheets/:id/trust                    the trust question
 *   POST /api/sheets/:id/return-credit            "Esta folha não funcionou"
 *   GET  /api/sheets/:id/geometry-url             a short-lived URL for the geometry package
 * Same shape as the other handlers: same origin for writes (403), a signed-in user (401), a
 * valid id, a validated body (400), the service, a small JSON answer. A sheet or group that is
 * not the caller's is a 404, the same as one that does not exist.
 */

export interface ReviewHandlerDeps {
  review: () => Promise<ReviewService>;
  user: (request: Request) => Promise<SessionUser | null>;
  log: Logger;
}

async function defaultDeps(): Promise<ReviewHandlerDeps> {
  // Imported here so tests of the handlers never load the server-only modules.
  const [{ getReviewService }, { userFromRequest }] = await Promise.all([
    import("./context"),
    import("@/lib/auth"),
  ]);
  return { review: getReviewService, user: userFromRequest, log: logger };
}

const BODY_LIMIT = 1_000;
const uuid = z.uuid();
const validId = (value: string) => uuid.safeParse(value).success;
const noStore = { "Cache-Control": "no-store" };

const limited = (seconds: number) =>
  problem(429, "rate_limited", { headers: { "Retry-After": String(seconds) } });

const conflict = (
  reason: string,
  extra: Record<string, string | number | boolean> = {},
) => problem(409, "conflict", { extra: { reason, ...extra } });

function failed(deps: ReviewHandlerDeps, route: string, error: unknown): Response {
  deps.log.error("review_request_failed", { route, error_code: errorCode(error) });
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

const ReviewBodySchema = z.strictObject({
  state: z.enum(["pending", "confirmed", "rejected"]),
});

/** PUT /api/sheets/:id/groups/:groupId/review */
export async function handleSetGroupReview(
  request: Request,
  sheetId: string,
  groupId: string,
  overrides: Partial<ReviewHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  if (!validId(sheetId) || !validId(groupId)) return problem(404, "not_found");
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = ReviewBodySchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.review()).setGroupState({
      userId: auth.user.id,
      sheetId,
      groupId,
      state: parsed.data.state,
    });
    if (result.ok) {
      return Response.json(
        { group: result.group, confirmed: result.confirmed, total: result.total },
        { headers: noStore },
      );
    }
    if (result.reason === "rate_limited") return limited(result.retryAfterSeconds);
    if (result.reason === "not_reviewable") return conflict("not_reviewable");
    return problem(404, "not_found");
  } catch (error) {
    return failed(deps, "/api/sheets/:id/groups/:groupId/review", error);
  }
}

const TrustBodySchema = z.strictObject({ answer: z.enum(["yes", "almost", "no"]) });

/** POST /api/sheets/:id/trust */
export async function handleTrust(
  request: Request,
  sheetId: string,
  overrides: Partial<ReviewHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  if (!validId(sheetId)) return problem(404, "not_found");
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = TrustBodySchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.review()).answerTrust({
      userId: auth.user.id,
      sheetId,
      answer: parsed.data.answer,
    });
    if (result.ok) return new Response(null, { status: 204, headers: noStore });
    if (result.reason === "rate_limited") return limited(result.retryAfterSeconds);
    if (result.reason === "already_answered") {
      return conflict("already_answered", { answer: result.answer });
    }
    if (result.reason === "not_ready") return conflict("not_ready");
    return problem(404, "not_found");
  } catch (error) {
    return failed(deps, "/api/sheets/:id/trust", error);
  }
}

const ReturnBodySchema = z.strictObject({});

/** POST /api/sheets/:id/return-credit */
export async function handleReturnCredit(
  request: Request,
  sheetId: string,
  overrides: Partial<ReviewHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  if (!validId(sheetId)) return problem(404, "not_found");
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = ReturnBodySchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.review()).returnCredit({
      userId: auth.user.id,
      sheetId,
    });
    if (result.ok) {
      return Response.json(
        { sheet: result.sheet, already: result.already },
        { headers: noStore },
      );
    }
    if (result.reason === "rate_limited") return limited(result.retryAfterSeconds);
    if (result.reason === "not_found") return problem(404, "not_found");
    return conflict(result.reason);
  } catch (error) {
    return failed(deps, "/api/sheets/:id/return-credit", error);
  }
}

/** GET /api/sheets/:id/geometry-url */
export async function handleGeometryUrl(
  request: Request,
  sheetId: string,
  overrides: Partial<ReviewHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: false });
  if (!auth.ok) return auth.response;
  if (!validId(sheetId)) return problem(404, "not_found");
  try {
    const result = await (await deps.review()).geometryUrl({
      userId: auth.user.id,
      sheetId,
    });
    if (result.ok) {
      return Response.json(
        { url: result.url, expiresAt: result.expiresAt.toISOString() },
        { headers: noStore },
      );
    }
    return result.reason === "rate_limited"
      ? limited(result.retryAfterSeconds)
      : problem(404, "not_found");
  } catch (error) {
    return failed(deps, "/api/sheets/:id/geometry-url", error);
  }
}
