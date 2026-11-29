import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

describe("next.config", () => {
  it("US-08.5: /pt/precos and /en/precos lead to the pricing page, and nothing else is redirected", async () => {
    const redirects = (await nextConfig.redirects?.()) ?? [];
    expect(redirects).toEqual([
      {
        source: "/:locale(en|pt)/precos",
        destination: "/:locale/pricing",
        permanent: false,
      },
    ]);
  });
});
