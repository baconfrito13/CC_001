import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_ROUTES, routeOfPageFile } from "../support/routes";

function pageFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return pageFiles(full);
    return name === "page.tsx" ? [full] : [];
  });
}

describe("every page is under the accessibility gate (S-08)", () => {
  const root = path.resolve(import.meta.dirname, "../../src/app/[locale]");
  const found = pageFiles(root).map((file) => routeOfPageFile(file));

  it("turns a page file into its route", () => {
    expect(routeOfPageFile("/x/src/app/[locale]/page.tsx")).toBe("/");
    expect(routeOfPageFile("/x/src/app/[locale]/(auth)/auth/confirm/page.tsx")).toBe(
      "/auth/confirm",
    );
    expect(routeOfPageFile("/x/src/app/[locale]/app/projetos/[id]/page.tsx")).toBe(
      "/app/projetos/[id]",
    );
  });

  it("the list of routes in the axe spec is exactly the pages of the app", () => {
    expect([...found].sort()).toEqual([...PAGE_ROUTES].sort());
  });
});
