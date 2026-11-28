/**
 * The pen a group was drawn with, as a colour the page may paint. The engine normalises colours
 * to `#rrggbb`, but patterns and shadings arrive as labels ("pattern:tiling:…"), and the value
 * comes out of a customer's PDF: only a plain hex colour is ever put in a style attribute.
 */

const HEX = /^#[0-9a-fA-F]{6}$/;

export type Pen =
  | { kind: "colour"; value: string }
  | { kind: "pattern" }
  | { kind: "none" };

export function penOf(value: string | null): Pen {
  if (value === null || value === "none") return { kind: "none" };
  return HEX.test(value)
    ? { kind: "colour", value: value.toLowerCase() }
    : { kind: "pattern" };
}
