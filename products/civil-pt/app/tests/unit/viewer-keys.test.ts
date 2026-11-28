import { describe, expect, it } from "vitest";
import { commandFor, type KeyInfo, PAN_STEP_PX } from "@/lib/viewer/keys";

const key = (k: string, extra: Partial<KeyInfo> = {}): KeyInfo => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...extra,
});

describe("US-05.5: every action of the review has a key", () => {
  it("Ctrl+Z and Cmd+Z undo, from the table and from the sheet", () => {
    for (const scope of ["table", "viewer"] as const) {
      expect(commandFor(key("z", { ctrlKey: true }), scope)).toEqual({ type: "undo" });
      expect(commandFor(key("z", { metaKey: true }), scope)).toEqual({ type: "undo" });
      expect(commandFor(key("Z", { ctrlKey: true }), scope)).toEqual({ type: "undo" });
    }
  });

  it("Ctrl+Shift+Z is not undo, and other modified keys are left to the browser", () => {
    expect(commandFor(key("z", { ctrlKey: true, shiftKey: true }), "table")).toBeNull();
    expect(commandFor(key("a", { ctrlKey: true }), "table")).toBeNull();
    expect(commandFor(key("r", { metaKey: true }), "table")).toBeNull();
    expect(commandFor(key("a", { altKey: true }), "table")).toBeNull();
  });

  it("A accepts and R rejects the selected group", () => {
    expect(commandFor(key("a"), "table")).toEqual({ type: "accept" });
    expect(commandFor(key("A", { shiftKey: true }), "table")).toEqual({ type: "accept" });
    expect(commandFor(key("r"), "viewer")).toEqual({ type: "reject" });
  });

  it("the arrows move the row in the table and the sheet in the viewer", () => {
    expect(commandFor(key("ArrowDown"), "table")).toEqual({ type: "next" });
    expect(commandFor(key("ArrowUp"), "table")).toEqual({ type: "previous" });
    expect(commandFor(key("ArrowLeft"), "table")).toBeNull();
    expect(commandFor(key("ArrowLeft"), "viewer")).toEqual({
      type: "pan",
      dx: PAN_STEP_PX,
      dy: 0,
    });
    expect(commandFor(key("ArrowRight"), "viewer")).toEqual({
      type: "pan",
      dx: -PAN_STEP_PX,
      dy: 0,
    });
    expect(commandFor(key("ArrowUp"), "viewer")).toEqual({
      type: "pan",
      dx: 0,
      dy: PAN_STEP_PX,
    });
    expect(commandFor(key("ArrowDown"), "viewer")).toEqual({
      type: "pan",
      dx: 0,
      dy: -PAN_STEP_PX,
    });
  });

  it("J and K move the row, + and - zoom, 0 fits the sheet", () => {
    expect(commandFor(key("j"), "viewer")).toEqual({ type: "next" });
    expect(commandFor(key("k"), "viewer")).toEqual({ type: "previous" });
    expect(commandFor(key("+"), "viewer")).toEqual({ type: "zoomIn" });
    expect(commandFor(key("="), "table")).toEqual({ type: "zoomIn" });
    expect(commandFor(key("-"), "viewer")).toEqual({ type: "zoomOut" });
    expect(commandFor(key("0"), "viewer")).toEqual({ type: "fit" });
  });

  it("Tab, Enter, Space and Escape are never taken: the browser's own keys keep working", () => {
    for (const k of ["Tab", "Enter", " ", "Escape", "Shift", "Home", "PageDown"]) {
      expect(commandFor(key(k), "table"), k).toBeNull();
      expect(commandFor(key(k), "viewer"), k).toBeNull();
    }
  });
});
