/**
 * The keyboard of the review page: which key does what. Pure, so every shortcut is tested
 * without a browser. The page applies a command only while focus is inside the review area
 * (WCAG 2.1.4: a one-character shortcut must not be active outside its component).
 */

export type Command =
  | { type: "undo" }
  | { type: "accept" }
  | { type: "reject" }
  | { type: "next" }
  | { type: "previous" }
  | { type: "zoomIn" }
  | { type: "zoomOut" }
  | { type: "fit" }
  | { type: "pan"; dx: number; dy: number };

export interface KeyInfo {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Pixels one arrow key press moves the sheet. */
export const PAN_STEP_PX = 80;

/** Where the key was pressed: on the sheet (arrows pan) or in the table (arrows move the row). */
export type Scope = "viewer" | "table";

export function commandFor(event: KeyInfo, scope: Scope): Command | null {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

  // Undo is the one command with a modifier: it works from anywhere in the review area.
  if (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    key === "z" &&
    !event.shiftKey
  ) {
    return { type: "undo" };
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return null;

  switch (key) {
    case "a":
      return { type: "accept" };
    case "r":
      return { type: "reject" };
    case "j":
      return { type: "next" };
    case "k":
      return { type: "previous" };
    case "+":
    case "=":
      return { type: "zoomIn" };
    case "-":
    case "_":
      return { type: "zoomOut" };
    case "0":
      return { type: "fit" };
  }
  if (scope === "table") {
    if (key === "ArrowDown") return { type: "next" };
    if (key === "ArrowUp") return { type: "previous" };
    return null;
  }
  switch (key) {
    case "ArrowLeft":
      return { type: "pan", dx: PAN_STEP_PX, dy: 0 };
    case "ArrowRight":
      return { type: "pan", dx: -PAN_STEP_PX, dy: 0 };
    case "ArrowUp":
      return { type: "pan", dx: 0, dy: PAN_STEP_PX };
    case "ArrowDown":
      return { type: "pan", dx: 0, dy: -PAN_STEP_PX };
  }
  return null;
}
