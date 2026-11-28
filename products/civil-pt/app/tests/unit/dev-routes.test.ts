import { describe, expect, it } from "vitest";
import { devRoutesEnabled } from "@/lib/dev";
import { parseEnv } from "@/lib/env";

const parse = (source: Record<string, string>) =>
  parseEnv({ NODE_ENV: "development", ...source });

describe("development routes (T-10, SR-08)", () => {
  it("exist only while every test adapter is active", () => {
    expect(devRoutesEnabled(parse({}))).toBe(true);
    expect(devRoutesEnabled(parse({ EMAIL_ADAPTER: "console" }))).toBe(true);
    const supabase = {
      NEXT_PUBLIC_SUPABASE_URL: "https://demo.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
    };
    expect(devRoutesEnabled(parse({ ...supabase, STORAGE_ADAPTER: "supabase" }))).toBe(
      false,
    );
    expect(
      devRoutesEnabled(
        parse({ ...supabase, DATA_ADAPTER: "supabase", AUTH_ADAPTER: "supabase" }),
      ),
    ).toBe(false);
    expect(
      devRoutesEnabled(
        parse({ EMAIL_ADAPTER: "resend", RESEND_API_KEY: "k", EMAIL_FROM: "A <a@b.pt>" }),
      ),
    ).toBe(false);
  });

  it("cannot be reached on a production server: it refuses to boot with the adapters they need", () => {
    expect(() => parseEnv({ NODE_ENV: "production" })).toThrow(
      /test adapter, not allowed in production/,
    );
  });

  it("the mock sign-in needs the memory data store (the accounts live there)", () => {
    expect(() =>
      parse({
        DATA_ADAPTER: "supabase",
        NEXT_PUBLIC_SUPABASE_URL: "https://demo.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
        SUPABASE_SERVICE_ROLE_KEY: "service",
      }),
    ).toThrow(/AUTH_ADAPTER=mock: needs DATA_ADAPTER=memory/);
  });
});
