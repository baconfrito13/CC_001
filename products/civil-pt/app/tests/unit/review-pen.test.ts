import { describe, expect, it } from "vitest";
import { penOf } from "@/components/review/pen";

describe("the pen of a group (T-12: the colour comes out of a customer's PDF)", () => {
  it("a plain hex colour is a colour, in lower case", () => {
    expect(penOf("#E0007A")).toEqual({ kind: "colour", value: "#e0007a" });
    expect(penOf("#000000")).toEqual({ kind: "colour", value: "#000000" });
  });

  it("no pen at all, or the engine's 'none', is no pen", () => {
    expect(penOf(null)).toEqual({ kind: "none" });
    expect(penOf("none")).toEqual({ kind: "none" });
  });

  it("a pattern or shading label is a pattern, never a colour to paint", () => {
    expect(penOf("pattern:tiling:12")).toEqual({ kind: "pattern" });
    expect(penOf("shading:axial")).toEqual({ kind: "pattern" });
  });

  it("anything that is not exactly #rrggbb never reaches a style attribute", () => {
    for (const hostile of [
      "red",
      "#fff",
      "#12345678",
      "#12345g",
      "#e0007a; background: url(https://example.test/x)",
      "#e0007a\n",
      "url(javascript:1)",
      "expression(1)",
      "",
    ]) {
      expect(penOf(hostile).kind, hostile).not.toBe("colour");
    }
  });
});
