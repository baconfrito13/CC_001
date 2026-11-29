import { describe, expect, it } from "vitest";
import {
  canReturnSheet,
  HISTORY_LIMIT,
  moveSelection,
  opensTrustQuestion,
  owesTrustAnswer,
  popAction,
  progressOf,
  pushAction,
  type ReviewAction,
  type ReviewRow,
  totalsOf,
  trustThreshold,
} from "@/lib/viewer/review";

const row = (
  id: string,
  state: ReviewRow["reviewState"],
  kind: ReviewRow["kind"] = "area",
  quantity = 10,
): ReviewRow => ({
  id,
  kind,
  areaM2: kind === "area" ? quantity : null,
  perimeterM: kind === "area" ? quantity / 2 : null,
  lengthM: kind === "length" ? quantity : null,
  reviewState: state,
});

describe("US-05.1: 'N de M confirmados'", () => {
  it("counts the confirmed groups out of all of them", () => {
    const rows = [row("a", "confirmed"), row("b", "pending"), row("c", "rejected")];
    expect(progressOf(rows)).toEqual({ confirmed: 1, total: 3 });
    expect(progressOf([])).toEqual({ confirmed: 0, total: 0 });
  });
});

describe("US-05.2: a rejected group is in no total", () => {
  const rows = [
    row("room", "confirmed", "area", 100),
    row("slab", "confirmed", "area", 60),
    row("wall", "confirmed", "length", 40),
    row("hatch", "pending", "area", 7),
    row("pipe", "pending", "length", 12.5),
    row("noise", "rejected", "area", 999),
    row("trace", "rejected", "length", 888),
  ];

  it("sums what is confirmed and what is still to decide, areas and lengths apart", () => {
    const { confirmed, pending } = totalsOf(rows);
    expect(confirmed).toEqual({ groups: 3, areaM2: 160, lengthM: 40 });
    expect(pending).toEqual({ groups: 2, areaM2: 7, lengthM: 12.5 });
  });

  it("a rejected group changes neither total, and restoring it changes them back", () => {
    const base = totalsOf(rows.filter((r) => r.id !== "noise" && r.id !== "trace"));
    expect(totalsOf(rows)).toEqual(base);

    const rejected = rows.map((r) =>
      r.id === "slab" ? { ...r, reviewState: "rejected" as const } : r,
    );
    expect(totalsOf(rejected).confirmed).toEqual({ groups: 2, areaM2: 100, lengthM: 40 });
    const restored = rejected.map((r) =>
      r.id === "slab" ? { ...r, reviewState: "confirmed" as const } : r,
    );
    expect(totalsOf(restored)).toEqual(totalsOf(rows));
  });

  it("a group never counts in the quantity it does not measure", () => {
    const { confirmed } = totalsOf([
      row("a", "confirmed", "area", 5),
      row("b", "confirmed", "length", 3),
    ]);
    expect(confirmed.areaM2).toBe(5);
    expect(confirmed.lengthM).toBe(3);
  });
});

describe("US-05.3: when the trust question appears", () => {
  it("asks after the third confirmation, once, and only if it was not answered", () => {
    expect(trustThreshold(12)).toBe(3);
    expect(opensTrustQuestion({ before: 2, after: 3, total: 12, answered: false })).toBe(
      true,
    );
    expect(opensTrustQuestion({ before: 1, after: 2, total: 12, answered: false })).toBe(
      false,
    );
    // Already past the third: a fourth confirmation does not ask again.
    expect(opensTrustQuestion({ before: 3, after: 4, total: 12, answered: false })).toBe(
      false,
    );
    expect(opensTrustQuestion({ before: 2, after: 3, total: 12, answered: true })).toBe(
      false,
    );
  });

  it("going down and up again asks again, because it is the third confirmation again", () => {
    expect(opensTrustQuestion({ before: 2, after: 3, total: 5, answered: false })).toBe(
      true,
    );
    expect(opensTrustQuestion({ before: 3, after: 2, total: 5, answered: false })).toBe(
      false,
    );
    expect(opensTrustQuestion({ before: 2, after: 3, total: 5, answered: false })).toBe(
      true,
    );
  });

  it("a sheet with fewer than three groups asks when all of them are confirmed", () => {
    expect(trustThreshold(2)).toBe(2);
    expect(trustThreshold(1)).toBe(1);
    expect(trustThreshold(0)).toBe(1);
    expect(opensTrustQuestion({ before: 1, after: 2, total: 2, answered: false })).toBe(
      true,
    );
    expect(opensTrustQuestion({ before: 0, after: 1, total: 1, answered: false })).toBe(
      true,
    );
  });

  it("the question is still owed after it was dismissed, until it is answered", () => {
    expect(owesTrustAnswer({ confirmed: 3, total: 12, answered: false })).toBe(true);
    expect(owesTrustAnswer({ confirmed: 2, total: 12, answered: false })).toBe(false);
    expect(owesTrustAnswer({ confirmed: 9, total: 12, answered: true })).toBe(false);
  });
});

describe("US-05.7: when a sheet can be given back", () => {
  it("only a processed sheet with nothing confirmed that was not given back already", () => {
    const ok = { status: "ready", confirmed: 0, creditReturned: false };
    expect(canReturnSheet(ok)).toBe(true);
    expect(canReturnSheet({ ...ok, confirmed: 1 })).toBe(false);
    expect(canReturnSheet({ ...ok, creditReturned: true })).toBe(false);
    for (const status of [
      "uploaded",
      "queued",
      "processing",
      "failed",
      "low_diversity",
    ]) {
      expect(canReturnSheet({ ...ok, status }), status).toBe(false);
    }
  });
});

describe("US-05.2: undo (Ctrl+Z)", () => {
  const action = (
    groupId: string,
    from: ReviewAction["from"],
    to: ReviewAction["to"],
  ): ReviewAction => ({
    groupId,
    from,
    to,
  });

  it("undoes the last action first and leaves the others", () => {
    let stack: ReviewAction[] = [];
    stack = pushAction(stack, action("a", "pending", "confirmed"));
    stack = pushAction(stack, action("b", "pending", "rejected"));
    const first = popAction(stack);
    expect(first?.action).toEqual(action("b", "pending", "rejected"));
    const second = popAction(first?.rest ?? []);
    expect(second?.action).toEqual(action("a", "pending", "confirmed"));
    expect(popAction(second?.rest ?? [])).toBeUndefined();
  });

  it("a change to the state the group already has is not an action", () => {
    expect(pushAction([], action("a", "confirmed", "confirmed"))).toEqual([]);
  });

  it("does not change the stack it was given", () => {
    const stack = [action("a", "pending", "confirmed")];
    pushAction(stack, action("b", "pending", "rejected"));
    popAction(stack);
    expect(stack).toHaveLength(1);
  });

  it("keeps the most recent actions when the history is full", () => {
    let stack: ReviewAction[] = [];
    for (let i = 0; i < HISTORY_LIMIT + 25; i += 1) {
      stack = pushAction(stack, action(`g${i}`, "pending", "confirmed"));
    }
    expect(stack).toHaveLength(HISTORY_LIMIT);
    expect(stack[stack.length - 1]?.groupId).toBe(`g${HISTORY_LIMIT + 24}`);
  });
});

describe("moving through the table with the keyboard", () => {
  const ids = ["a", "b", "c"];
  it("moves one row and stops at the ends", () => {
    expect(moveSelection(ids, "a", 1)).toBe("b");
    expect(moveSelection(ids, "c", 1)).toBe("c");
    expect(moveSelection(ids, "a", -1)).toBe("a");
    expect(moveSelection(ids, "c", -1)).toBe("b");
  });

  it("with nothing selected, next picks the first row and previous the last", () => {
    expect(moveSelection(ids, null, 1)).toBe("a");
    expect(moveSelection(ids, null, -1)).toBe("c");
    expect(moveSelection(ids, "gone", 1)).toBe("a");
    expect(moveSelection([], null, 1)).toBeNull();
  });
});
