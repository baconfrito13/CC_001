import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  type AccountHandlerDeps,
  handleDeleteAccount,
  handleExport,
  handleOpenSample,
} from "@/lib/account/handlers";
import type { AccountService } from "@/lib/account/service";
import type { SessionUser } from "@/lib/auth/types";
import { createLogger } from "@/lib/core/logger";

const user: SessionUser = { id: randomUUID(), email: "ana@empresa.pt", locale: "pt" };
const log = createLogger(() => {});

function service(overrides: Partial<AccountService> = {}): AccountService {
  return {
    openSample: vi.fn(async () => ({
      ok: true as const,
      projectId: "project-1",
      sheetId: "sheet-1",
      created: true,
    })),
    exportData: vi.fn(async () => ({
      ok: true as const,
      data: { format: "x" } as never,
      fileName: "dados.json",
    })),
    deleteAccount: vi.fn(async () => ({ ok: true as const })),
    ...overrides,
  };
}

function deps(
  account: AccountService,
  who: SessionUser | null = user,
): AccountHandlerDeps {
  return {
    account: async () => account,
    user: async () => who,
    signOut: async () =>
      new Response(JSON.stringify({ ok: true }), {
        headers: { "set-cookie": "rastoplan_session=; Max-Age=0" },
      }),
    log,
  };
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3100${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3100", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("POST /api/account/sample (US-11)", () => {
  it("US-11.1: answers 201 with the project and sheet, 200 when it already existed", async () => {
    const account = service();
    const created = await handleOpenSample(
      post("/api/account/sample", { locale: "pt" }),
      deps(account),
    );
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({
      projectId: "project-1",
      sheetId: "sheet-1",
      created: true,
    });
    expect(account.openSample).toHaveBeenCalledWith({ userId: user.id, locale: "pt" });

    const again = await handleOpenSample(
      post("/api/account/sample", { locale: "pt" }),
      deps(
        service({
          openSample: vi.fn(async () => ({
            ok: true as const,
            projectId: "project-1",
            sheetId: "sheet-1",
            created: false,
          })),
        }),
      ),
    );
    expect(again.status).toBe(200);
  });

  it("US-01.7: no session is 401, another origin is 403, a bad body is 400", async () => {
    expect(
      (
        await handleOpenSample(
          post("/api/account/sample", { locale: "pt" }),
          deps(service(), null),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await handleOpenSample(
          post(
            "/api/account/sample",
            { locale: "pt" },
            { origin: "https://evil.example" },
          ),
          deps(service()),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await handleOpenSample(
          post("/api/account/sample", { locale: "fr" }),
          deps(service()),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await handleOpenSample(
          post("/api/account/sample", { locale: "pt", extra: 1 }),
          deps(service()),
        )
      ).status,
    ).toBe(400);
  });

  it("a rate limit is 429 with Retry-After, and an unknown account is 404", async () => {
    const limited = await handleOpenSample(
      post("/api/account/sample", { locale: "pt" }),
      deps(
        service({
          openSample: vi.fn(async () => ({
            ok: false as const,
            reason: "rate_limited" as const,
            retryAfterSeconds: 90,
          })),
        }),
      ),
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("90");
    const missing = await handleOpenSample(
      post("/api/account/sample", { locale: "pt" }),
      deps(
        service({
          openSample: vi.fn(async () => ({
            ok: false as const,
            reason: "not_found" as const,
          })),
        }),
      ),
    );
    expect(missing.status).toBe(404);
  });

  it("an unexpected failure is 500 problem+json without the error's message", async () => {
    const response = await handleOpenSample(
      post("/api/account/sample", { locale: "pt" }),
      deps(
        service({
          openSample: vi.fn(async () => {
            throw new Error("secret detail ana@empresa.pt");
          }),
        }),
      ),
    );
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret detail");
  });
});

describe("POST /api/account/export (US-15.1)", () => {
  it("US-15.1: a download of JSON, never cached, named by the service", async () => {
    const response = await handleExport(
      post("/api/account/export", { locale: "pt" }),
      deps(service()),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="dados.json"',
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(JSON.parse(await response.text())).toEqual({ format: "x" });
  });

  it("asks the service for the signed-in account only, with its email", async () => {
    const account = service();
    await handleExport(post("/api/account/export", { locale: "en" }), deps(account));
    expect(account.exportData).toHaveBeenCalledWith({
      userId: user.id,
      email: user.email,
      locale: "en",
    });
  });

  it("no session is 401; a limit is 429", async () => {
    expect(
      (
        await handleExport(
          post("/api/account/export", { locale: "pt" }),
          deps(service(), null),
        )
      ).status,
    ).toBe(401);
    const limited = await handleExport(
      post("/api/account/export", { locale: "pt" }),
      deps(
        service({
          exportData: vi.fn(async () => ({
            ok: false as const,
            reason: "rate_limited" as const,
            retryAfterSeconds: 30,
          })),
        }),
      ),
    );
    expect(limited.status).toBe(429);
  });
});

describe("POST /api/account/delete (US-15.2)", () => {
  const body = { locale: "pt", confirmEmail: "ana@empresa.pt" };

  it("US-15.2: erases the account and ends the session in the same answer", async () => {
    const account = service();
    const response = await handleDeleteAccount(
      post("/api/account/delete", body),
      deps(account),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(account.deleteAccount).toHaveBeenCalledWith({
      userId: user.id,
      email: user.email,
      locale: "pt",
      confirmEmail: "ana@empresa.pt",
    });
  });

  it("maps each refusal to its own status and code", async () => {
    const refuse = (reason: string) =>
      handleDeleteAccount(
        post("/api/account/delete", body),
        deps(
          service({
            deleteAccount: vi.fn(async () => ({ ok: false as const, reason }) as never),
          }),
        ),
      );
    const mismatch = await refuse("email_mismatch");
    expect(mismatch.status).toBe(422);
    expect((await mismatch.json()).reason).toBe("email_mismatch");
    const frozen = await refuse("frozen");
    expect(frozen.status).toBe(409);
    expect((await frozen.json()).code).toBe("account_frozen");
    const provider = await refuse("provider_unavailable");
    expect(provider.status).toBe(503);
    expect((await provider.json()).reason).toBe("provider_unavailable");
    expect((await refuse("not_found")).status).toBe(404);
  });

  it("does not sign the person out when nothing was erased", async () => {
    const response = await handleDeleteAccount(
      post("/api/account/delete", body),
      deps(
        service({
          deleteAccount: vi.fn(async () => ({
            ok: false as const,
            reason: "email_mismatch" as const,
          })),
        }),
      ),
    );
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("requires a session, the same origin and an exact body", async () => {
    expect(
      (
        await handleDeleteAccount(
          post("/api/account/delete", body),
          deps(service(), null),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await handleDeleteAccount(
          post("/api/account/delete", body, { origin: "https://evil.example" }),
          deps(service()),
        )
      ).status,
    ).toBe(403);
    for (const bad of [
      { locale: "pt" },
      { locale: "pt", confirmEmail: "" },
      { locale: "pt", confirmEmail: "a@b.pt", extra: true },
      "not json",
    ]) {
      const response = await handleDeleteAccount(
        post("/api/account/delete", bad),
        deps(service()),
      );
      expect(response.status).toBe(400);
    }
  });
});
