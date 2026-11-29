import { z } from "zod";
import { supportedLocales } from "@/config/site";
import type { SessionUser } from "@/lib/auth/types";
import { errorCode, type Logger, logger } from "@/lib/core/logger";
import { problem, zodErrors } from "@/lib/core/problem";
import { authorize } from "@/lib/documents/handlers";
import { readJsonBody } from "@/lib/http";
import type { AccountService } from "./service";

/**
 * Routes of the account's own data (docs/04-architecture.md section 6):
 *   POST /api/account/sample   open the sample project (US-11)
 *   POST /api/account/export   download everything the account owns as JSON (US-15.1)
 *   POST /api/account/delete   erase the account, the email typed to confirm (US-15.2)
 * Same shape as the other handlers: same origin (403), a signed-in user (401), a validated body
 * (400), the service, a small answer. All are writes or sensitive reads, so none is a GET.
 */

export interface AccountHandlerDeps {
  account: () => Promise<AccountService>;
  user: (request: Request) => Promise<SessionUser | null>;
  /** Cookies that end the session of the request (after the account is gone). */
  signOut: (request: Request) => Promise<Response>;
  log: Logger;
}

async function defaultDeps(): Promise<AccountHandlerDeps> {
  // Imported here so tests of the handlers never load the server-only modules.
  const [
    { getAccountService },
    { userFromRequest, getAuthProvider, authRequestFrom },
    auth,
  ] = await Promise.all([
    import("./context"),
    import("@/lib/auth"),
    import("@/lib/auth/handlers"),
  ]);
  const { NextResponse } = await import("next/server");
  return {
    account: getAccountService,
    user: userFromRequest,
    signOut: async (request) => {
      const cookies = await (await getAuthProvider()).signOut({
        request: authRequestFrom(request),
      });
      return auth.applyCookies(
        NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } }),
        cookies,
      );
    },
    log: logger,
  };
}

const BODY_LIMIT = 2_000;
const LocaleSchema = z.strictObject({ locale: z.enum(supportedLocales) });
const DeleteSchema = z.strictObject({
  locale: z.enum(supportedLocales),
  confirmEmail: z.string().min(1).max(320),
});

const noStore = { "Cache-Control": "no-store" };
const limited = (seconds: number) =>
  problem(429, "rate_limited", { headers: { "Retry-After": String(seconds) } });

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

function failed(deps: AccountHandlerDeps, route: string, error: unknown): Response {
  deps.log.error("account_request_failed", { route, error_code: errorCode(error) });
  return problem(500, "internal");
}

/** POST /api/account/sample */
export async function handleOpenSample(
  request: Request,
  overrides: Partial<AccountHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = LocaleSchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.account()).openSample({
      userId: auth.user.id,
      locale: parsed.data.locale,
    });
    if (result.ok) {
      return Response.json(
        { projectId: result.projectId, sheetId: result.sheetId, created: result.created },
        { status: result.created ? 201 : 200, headers: noStore },
      );
    }
    if (result.reason === "rate_limited") return limited(result.retryAfterSeconds);
    return problem(404, "not_found");
  } catch (error) {
    return failed(deps, "/api/account/sample", error);
  }
}

/** POST /api/account/export */
export async function handleExport(
  request: Request,
  overrides: Partial<AccountHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = LocaleSchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.account()).exportData({
      userId: auth.user.id,
      email: auth.user.email,
      locale: parsed.data.locale,
    });
    if (!result.ok) return limited(result.retryAfterSeconds);
    return new Response(`${JSON.stringify(result.data, null, 2)}\n`, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.fileName}"`,
        ...noStore,
      },
    });
  } catch (error) {
    return failed(deps, "/api/account/export", error);
  }
}

/** POST /api/account/delete */
export async function handleDeleteAccount(
  request: Request,
  overrides: Partial<AccountHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = DeleteSchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.account()).deleteAccount({
      userId: auth.user.id,
      email: auth.user.email,
      locale: parsed.data.locale,
      confirmEmail: parsed.data.confirmEmail,
    });
    if (result.ok) return await deps.signOut(request);
    switch (result.reason) {
      case "rate_limited":
        return limited(result.retryAfterSeconds);
      case "email_mismatch":
        return problem(422, "invalid_request", { extra: { reason: "email_mismatch" } });
      case "frozen":
        return problem(409, "account_frozen");
      case "provider_unavailable":
        return problem(503, "service_unavailable", {
          extra: { reason: "provider_unavailable" },
        });
      case "not_found":
        return problem(404, "not_found");
    }
  } catch (error) {
    return failed(deps, "/api/account/delete", error);
  }
}
