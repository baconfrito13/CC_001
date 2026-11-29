import { beforeEach, describe, expect, it, vi } from "vitest";

const createServerClient = vi.hoisted(() => vi.fn(() => ({ auth: {} })));
vi.mock("@supabase/ssr", () => ({ createServerClient }));

import { realSupabaseClients } from "@/lib/auth/supabase-clients";
import { SESSION_TTL_SECONDS } from "@/lib/auth/types";

describe("Supabase session cookie (Cookie Policy: up to 30 days)", () => {
  beforeEach(() => createServerClient.mockClear());

  it("R06: the server client sets the session cookie with the 30-day limit, not the library's 400 days", () => {
    const clients = realSupabaseClients({
      url: "https://example.supabase.co",
      anonKey: "anon-key",
    });
    clients.session({ getAll: () => [], setAll: () => undefined });

    expect(SESSION_TTL_SECONDS).toBe(30 * 24 * 60 * 60);
    expect(createServerClient).toHaveBeenCalledTimes(1);
    const calls = createServerClient.mock.calls as unknown as [
      string,
      string,
      { cookieOptions?: { maxAge?: number } },
    ][];
    expect(calls[0]?.[2].cookieOptions?.maxAge).toBe(SESSION_TTL_SECONDS);
  });
});
