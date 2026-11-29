import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FinishInput, NewSheet, NewSheetGroup } from "@/lib/data/types";
import type { Harness } from "./harness";
import { days, minutes, T0 } from "./ledger.contract";

export const page = (pageNo: number, overrides: Partial<NewSheet> = {}): NewSheet => ({
  pageNo,
  widthPt: 1683.78,
  heightPt: 1190.55,
  scaleRatio: 100,
  scaleSource: "detected",
  ...overrides,
});

export const group = (overrides: Partial<NewSheetGroup> = {}): NewSheetGroup => ({
  styleKey: "#ff0000|-|0.35|@0",
  kind: "area",
  stroke: "#ff0000",
  fill: null,
  lineWidthPt: 0.35,
  dash: null,
  elementCount: 1,
  areaM2: 102.3,
  perimeterM: 41.3,
  lengthM: null,
  ...overrides,
});

export const lineGroup = (overrides: Partial<NewSheetGroup> = {}): NewSheetGroup =>
  group({
    styleKey: "#0000ff|-|0.5|@0",
    kind: "length",
    stroke: "#0000ff",
    lineWidthPt: 0.5,
    areaM2: null,
    perimeterM: null,
    lengthM: 40,
    ...overrides,
  });

/**
 * The processing queue contract (slice S-04): reserve-and-queue, claim, finish, sweep. The same
 * scenarios run against the in-memory store and the SQL functions of the migration (and, in
 * `npm run test:pg`, a real Postgres), which keeps test mode honest about the ledger.
 */
/** Fresh harness per group of scenarios: the queue is global, so groups must not share it. */
export function inOwnHarness(
  title: string,
  create: () => Promise<Harness>,
  define: (world: World) => void,
) {
  describe(title, () => {
    let h: Harness;
    beforeAll(async () => {
      h = await create();
    });
    afterAll(async () => {
      await h.close();
    });
    define(worldOf(() => h));
  });
}

export type World = ReturnType<typeof worldOf>;

export function worldOf(get: () => Harness) {
  const h = () => get();
  const queue = () => h().store.processing;
  const ws = () => h().store.workspace;
  const ledger = () => h().store.ledger;

  /** A user with `sheets` trial sheets valid for 14 days, like a new account. */
  const trialUser = async (sheets = 5, now = T0) => {
    const userId = await h().newUser();
    await ledger().grantTrial({
      userId,
      email: `${userId}@empresa-exemplo.pt`,
      sheets,
      days: 14,
      now,
    });
    return userId;
  };

  /** One document with `pages` uploaded sheets, each with a 1:100 scale unless overridden. */
  const sheetsOf = async (userId: string, pages: NewSheet[] = [page(1)]) => {
    const project = await ws().createProject({ userId, name: "Rede de águas", now: T0 });
    const documentId = randomUUID();
    const registered = await ws().registerDocument({
      userId,
      projectId: project.id,
      documentId,
      storagePath: `${userId}/${project.id}/${documentId}.pdf`,
      fileName: "planta.pdf",
      sizeBytes: 1_000_000,
      now: T0,
    });
    if (!registered.ok) throw new Error("document not registered");
    const done = await ws().finalizeDocument({
      userId,
      documentId,
      pageCount: pages.length,
      sheets: pages,
      now: minutes(1),
    });
    if (!done.ok) throw new Error("finalize failed");
    return {
      project,
      documentId,
      storagePath: registered.document.storagePath,
      sheets: done.document.sheets,
    };
  };

  const oneSheet = async (userId: string, scale: Partial<NewSheet> = {}) => {
    const made = await sheetsOf(userId, [page(1, scale)]);
    const sheet = made.sheets[0];
    if (!sheet) throw new Error("no sheet");
    return { ...made, sheet };
  };

  const available = async (userId: string, now = T0) =>
    (await ledger().balance({ userId, now })).available;

  const statusOf = async (userId: string, sheetId: string) =>
    (await ws().getSheet({ userId, sheetId }))?.status;

  /**
   * Claim until this sheet comes out, as an executor draining a shared queue would. Sheets
   * other scenarios left queued are claimed on the way (and stay `processing`): every
   * scenario only looks at its own sheets.
   */
  const claimSheet = async (sheetId: string, now = minutes(5)) => {
    for (let i = 0; i < 1_000; i += 1) {
      const claimed = await queue().claimNext({ now, perUser: 1_000 });
      if (!claimed) break;
      if (claimed.sheetId === sheetId) return claimed;
    }
    throw new Error("the sheet was never claimed");
  };

  /** Claim this sheet and finish it, as an executor would. */
  const claimAndFinish = async (
    sheetId: string,
    outcome: "ready" | "unsupported_raster" | "low_diversity" | "failed",
    now = minutes(5),
    result: FinishInput["result"] = {},
    scaleRatio = 100,
  ) => {
    const claimed = await claimSheet(sheetId, now);
    const finished = await queue().finish({ sheetId, outcome, scaleRatio, now, result });
    return { claimed, finished };
  };

  return {
    h,
    queue,
    ws,
    ledger,
    trialUser,
    sheetsOf,
    oneSheet,
    available,
    statusOf,
    claimSheet,
    claimAndFinish,
  };
}

/**
 * The processing queue contract (slice S-04): reserve-and-queue, claim, finish, sweep. The same
 * scenarios run against the in-memory store and the SQL functions of the migration (and, in
 * `npm run test:pg`, a real Postgres), which keeps test mode honest about the ledger.
 */
export function defineProcessingContract(label: string, create: () => Promise<Harness>) {
  const title = (part: string) => `processing queue contract (${part}): ${label}`;

  inOwnHarness(title("submit"), create, (w) => {
    const { queue, ws, ledger, trialUser, sheetsOf, oneSheet, available, statusOf } = w;

    it("US-08.7: queues an uploaded sheet and takes one sheet from the balance, once", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      expect(await available(user)).toBe(5);

      const first = await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      expect(first).toEqual({
        ok: true,
        status: "queued",
        alreadyQueued: false,
        charged: true,
      });
      expect(await statusOf(user, sheet.id)).toBe("queued");
      expect(await available(user)).toBe(4);

      const again = await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      expect(again).toEqual({
        ok: true,
        status: "queued",
        alreadyQueued: true,
        charged: false,
      });
      expect(await available(user)).toBe(4);
    });

    it("T-06: a sheet already being processed is not queued or charged again", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      await w.claimSheet(sheet.id, minutes(1));
      expect(await statusOf(user, sheet.id)).toBe("processing");

      const again = await queue().submit({
        userId: user,
        sheetId: sheet.id,
        now: minutes(2),
      });
      expect(again).toMatchObject({
        ok: true,
        status: "processing",
        alreadyQueued: true,
        charged: false,
      });
      expect(await available(user)).toBe(4);
    });

    it("US-08.7: a processed sheet is queued again for free", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      await w.claimAndFinish(sheet.id, "ready");
      expect(await available(user)).toBe(4);

      const again = await queue().submit({
        userId: user,
        sheetId: sheet.id,
        now: minutes(10),
      });
      expect(again).toEqual({
        ok: true,
        status: "queued",
        alreadyQueued: false,
        charged: false,
      });
      expect(await statusOf(user, sheet.id)).toBe("queued");
      expect(await available(user)).toBe(4);
      const rerun = await w.claimAndFinish(sheet.id, "ready", minutes(11));
      expect(rerun.finished).toMatchObject({ ok: true, ledger: "committed" });
      expect(await available(user)).toBe(4);
    });

    it("US-08.5: with no balance nothing is queued and the sheet stays as it was", async () => {
      const user = await w.h().newUser();
      const { sheet } = await oneSheet(user);
      const result = await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      expect(result).toEqual({ ok: false, reason: "no_balance" });
      expect(await statusOf(user, sheet.id)).toBe("uploaded");
    });

    it("US-08.6: the 6th sheet of a 5-sheet trial is refused", async () => {
      const user = await trialUser(5);
      const { sheets } = await sheetsOf(
        user,
        Array.from({ length: 6 }, (_, i) => page(i + 1)),
      );
      const results = [];
      for (const sheet of sheets) {
        results.push(await queue().submit({ userId: user, sheetId: sheet.id, now: T0 }));
      }
      expect(results.slice(0, 5).every((r) => r.ok)).toBe(true);
      expect(results[5]).toEqual({ ok: false, reason: "no_balance" });
      expect(await statusOf(user, sheets[5]?.id ?? "")).toBe("uploaded");
      expect(await available(user)).toBe(0);
    });

    it("US-08.6: after day 15 the unused trial sheets are gone and nothing is queued", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      const late = days(15);
      expect(await available(user, late)).toBe(0);
      expect(
        await queue().submit({ userId: user, sheetId: sheet.id, now: late }),
      ).toEqual({ ok: false, reason: "no_balance" });
    });

    it("US-03.2: a sheet without a scale is not queued and costs nothing", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user, { scaleRatio: null, scaleSource: null });
      expect(await queue().submit({ userId: user, sheetId: sheet.id, now: T0 })).toEqual({
        ok: false,
        reason: "scale_required",
      });
      expect(await statusOf(user, sheet.id)).toBe("uploaded");
      expect(await available(user)).toBe(5);
    });

    it("US-02.6: another user's sheet is not found and nothing is charged to either", async () => {
      const owner = await trialUser(5);
      const other = await trialUser(5);
      const { sheet } = await oneSheet(owner);
      expect(await queue().submit({ userId: other, sheetId: sheet.id, now: T0 })).toEqual(
        { ok: false, reason: "not_found" },
      );
      expect(await statusOf(owner, sheet.id)).toBe("uploaded");
      expect(await available(owner)).toBe(5);
      expect(await available(other)).toBe(5);
      expect(
        await queue().submit({ userId: owner, sheetId: randomUUID(), now: T0 }),
      ).toEqual({ ok: false, reason: "not_found" });
    });

    it("US-08.12: a frozen account cannot start a new sheet, but a paid one can be recomputed", async () => {
      const user = await trialUser(5);
      const { sheets } = await sheetsOf(user, [page(1), page(2)]);
      const [paid, fresh] = sheets;
      if (!paid || !fresh) throw new Error("two sheets expected");
      await queue().submit({ userId: user, sheetId: paid.id, now: T0 });
      await w.claimAndFinish(paid.id, "ready");

      await w.h().setFrozen(user, true);
      expect(
        await queue().submit({ userId: user, sheetId: fresh.id, now: minutes(10) }),
      ).toEqual({ ok: false, reason: "frozen" });
      expect(await statusOf(user, fresh.id)).toBe("uploaded");
      expect(
        await queue().submit({ userId: user, sheetId: paid.id, now: minutes(10) }),
      ).toMatchObject({ ok: true, charged: false });
      await w.h().setFrozen(user, false);
    });

    it("T-06: three submits for three sheets with a balance of one queue exactly one", async () => {
      const user = await trialUser(1);
      const { sheets } = await sheetsOf(user, [page(1), page(2), page(3)]);
      const results = await Promise.all(
        sheets.map((sheet) =>
          queue().submit({ userId: user, sheetId: sheet.id, now: T0 }),
        ),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.filter((r) => !r.ok && r.reason === "no_balance")).toHaveLength(2);
      expect(await available(user)).toBe(0);
    });

    it("a sheet deleted with its project does not give its sheet back to the balance", async () => {
      const user = await trialUser(5);
      const { project, sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      await w.claimAndFinish(sheet.id, "ready");
      await ws().deleteProject({ userId: user, projectId: project.id });
      expect(await available(user)).toBe(4);
      expect(await ledger().balance({ userId: user, now: T0 })).toMatchObject({
        available: 4,
      });
    });
  });

  inOwnHarness(title("quota messages"), create, (w) => {
    const { queue, ledger, trialUser, oneSheet } = w;

    it("US-08.6: a used-up trial says so (kind trial)", async () => {
      const user = await trialUser(1);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      expect(await ledger().quotaState({ userId: user, now: T0 })).toEqual({
        kind: "trial",
        trialUsedUp: true,
      });
    });

    it("US-08.5: an expired trial is a plain 'no sheets' (kind trial, not used up)", async () => {
      const user = await trialUser(5);
      expect(await ledger().quotaState({ userId: user, now: days(15) })).toEqual({
        kind: "trial",
        trialUsedUp: false,
      });
    });

    it("US-08.5: after a purchase the kind is the purchase, never the old trial", async () => {
      const user = await trialUser(1);
      await ledger().grantLot({
        userId: user,
        origin: "pass",
        sheets: 1,
        expiresAt: days(90, minutes(5)),
        now: minutes(5),
      });
      expect(await ledger().quotaState({ userId: user, now: minutes(6) })).toEqual({
        kind: "pass",
        trialUsedUp: false,
      });
      await ledger().grantLot({
        userId: user,
        origin: "subscription",
        sheets: 50,
        expiresAt: days(90, minutes(7)),
        now: minutes(7),
      });
      expect(await ledger().quotaState({ userId: user, now: minutes(8) })).toEqual({
        kind: "subscription",
        trialUsedUp: false,
      });
    });

    it("US-08.5: an account that never had a lot counts as trial", async () => {
      const user = await w.h().newUser();
      expect(await ledger().quotaState({ userId: user, now: T0 })).toEqual({
        kind: "trial",
        trialUsedUp: false,
      });
    });
  });

  inOwnHarness(title("claim"), create, (w) => {
    const { queue, trialUser, sheetsOf, oneSheet, statusOf } = w;

    // First, on a queue nobody has touched: scenarios below leave sheets queued.
    it("US-04.5: an empty queue answers null", async () => {
      expect(await queue().claimNext({ now: minutes(40), perUser: 3 })).toBeNull();
    });

    it("US-04.5: queued becomes processing, oldest first, and carries what the executor needs", async () => {
      const user = await trialUser(5);
      const made = await sheetsOf(user, [page(1, { scaleRatio: 50 }), page(2)]);
      const [first, second] = made.sheets;
      if (!first || !second) throw new Error("two sheets expected");
      await queue().submit({ userId: user, sheetId: second.id, now: minutes(2) });
      await queue().submit({ userId: user, sheetId: first.id, now: minutes(3) });

      const one = await queue().claimNext({ now: minutes(4), perUser: 3 });
      expect(one).toEqual({
        sheetId: second.id,
        userId: user,
        projectId: made.project.id,
        documentId: made.documentId,
        pageNo: 2,
        scaleRatio: 100,
        storagePath: made.storagePath,
      });
      expect(await statusOf(user, second.id)).toBe("processing");
      expect(await statusOf(user, first.id)).toBe("queued");

      const two = await queue().claimNext({ now: minutes(4), perUser: 3 });
      expect(two).toMatchObject({ sheetId: first.id, pageNo: 1, scaleRatio: 50 });
      expect(await queue().claimNext({ now: minutes(4), perUser: 3 })).toBeNull();
    });

    it("T-07: a user with their share of sheets processing is skipped, others are not", async () => {
      const busy = await trialUser(5);
      const other = await trialUser(5);
      const made = await sheetsOf(
        busy,
        Array.from({ length: 4 }, (_, i) => page(i + 1)),
      );
      for (const [i, sheet] of made.sheets.entries()) {
        await queue().submit({ userId: busy, sheetId: sheet.id, now: minutes(10 + i) });
      }
      const theirs = await oneSheet(other);
      await queue().submit({ userId: other, sheetId: theirs.sheet.id, now: minutes(20) });

      // Two at a time for the busy account: its third sheet waits, the other user's goes.
      const claimed = [];
      for (let i = 0; i < 3; i += 1) {
        claimed.push(await queue().claimNext({ now: minutes(30), perUser: 2 }));
      }
      expect(claimed.map((c) => c?.userId)).toEqual([busy, busy, other]);
      expect(await queue().claimNext({ now: minutes(30), perUser: 2 })).toBeNull();
      expect(await statusOf(busy, made.sheets[2]?.id ?? "")).toBe("queued");
    });
  });

  inOwnHarness(title("finish"), create, (w) => {
    const { queue, ws, trialUser, oneSheet, available, statusOf, claimAndFinish } = w;

    it("US-04.5: a ready sheet keeps its counts and groups, and stays charged", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      const { finished } = await claimAndFinish(sheet.id, "ready", minutes(5), {
        elementCount: 1234,
        styleCount: 2,
        dominantShare: 0.41,
        geometryPath: "g/path.rgeo",
        durationMs: 480,
        groups: [group(), lineGroup()],
      });
      expect(finished).toEqual({ ok: true, status: "ready", ledger: "committed" });
      expect(await ws().getSheet({ userId: user, sheetId: sheet.id })).toMatchObject({
        status: "ready",
        elementCount: 1234,
        groupCount: 2,
        dominantShare: 0.41,
        needsRecalc: false,
      });
      expect(await available(user)).toBe(4);

      const groups = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
      expect(groups.map((g) => [g.kind, g.styleKey])).toEqual([
        ["area", "#ff0000|-|0.35|@0"],
        ["length", "#0000ff|-|0.5|@0"],
      ]);
      expect(groups[0]).toMatchObject({
        elementCount: 1,
        stroke: "#ff0000",
        fill: null,
        reviewState: "pending",
      });
      expect(groups[0]?.areaM2).toBeCloseTo(102.3, 6);
      expect(groups[0]?.perimeterM).toBeCloseTo(41.3, 6);
      expect(groups[1]?.lengthM).toBeCloseTo(40, 6);
    });

    it("US-02.6: another user reads no groups", async () => {
      const owner = await trialUser(5);
      const other = await trialUser(5);
      const { sheet } = await oneSheet(owner);
      await queue().submit({ userId: owner, sheetId: sheet.id, now: T0 });
      await claimAndFinish(sheet.id, "ready", minutes(5), { groups: [group()] });
      expect(await ws().listSheetGroups({ userId: other, sheetId: sheet.id })).toEqual(
        [],
      );
      expect(
        await ws().listSheetGroups({ userId: owner, sheetId: sheet.id }),
      ).toHaveLength(1);
    });

    it("US-04.4: a failed run gives the sheet back: the balance is unchanged", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      expect(await available(user)).toBe(4);
      const { finished } = await claimAndFinish(sheet.id, "failed", minutes(5), {
        failureReason: "invalid_pdf",
        durationMs: 12,
      });
      expect(finished).toEqual({ ok: true, status: "failed", ledger: "released" });
      expect(await statusOf(user, sheet.id)).toBe("failed");
      expect(await available(user)).toBe(5);
    });

    it("US-04.2: a raster sheet is refused without cost", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      const { finished } = await claimAndFinish(
        sheet.id,
        "unsupported_raster",
        minutes(5),
        {
          elementCount: 0,
        },
      );
      expect(finished).toEqual({
        ok: true,
        status: "unsupported_raster",
        ledger: "released",
      });
      expect(await statusOf(user, sheet.id)).toBe("unsupported_raster");
      expect(await available(user)).toBe(5);
    });

    it("US-04.6: a low-diversity sheet is refused without cost and remembers its dominant share", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      const { finished } = await claimAndFinish(sheet.id, "low_diversity", minutes(5), {
        elementCount: 38_000,
        dominantShare: 0.95,
      });
      expect(finished).toMatchObject({ ok: true, ledger: "released" });
      expect(await ws().getSheet({ userId: user, sheetId: sheet.id })).toMatchObject({
        status: "low_diversity",
        elementCount: 38_000,
        dominantShare: 0.95,
      });
      expect(await available(user)).toBe(5);
    });

    it("US-08.7: a run that fails on an already paid sheet keeps the charge and the old groups", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      await claimAndFinish(sheet.id, "ready", minutes(5), { groups: [group()] });

      await queue().submit({ userId: user, sheetId: sheet.id, now: minutes(10) });
      const { finished } = await claimAndFinish(sheet.id, "failed", minutes(11), {
        failureReason: "timeout",
      });
      expect(finished).toEqual({ ok: true, status: "failed", ledger: "kept" });
      expect(await available(user)).toBe(4);
      expect(await statusOf(user, sheet.id)).toBe("failed");
      expect(
        await ws().listSheetGroups({ userId: user, sheetId: sheet.id }),
      ).toHaveLength(1);
    });

    it("US-08.7: a failed sheet can be tried again and is charged once when it works", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      await claimAndFinish(sheet.id, "failed", minutes(5), {
        failureReason: "invalid_pdf",
      });
      expect(await available(user)).toBe(5);

      const retry = await queue().submit({
        userId: user,
        sheetId: sheet.id,
        now: minutes(6),
      });
      expect(retry).toMatchObject({ ok: true, charged: true });
      await claimAndFinish(sheet.id, "ready", minutes(7), { groups: [group()] });
      expect(await available(user)).toBe(4);
    });

    it("US-04.5: a re-run replaces the groups of the earlier run", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      await claimAndFinish(sheet.id, "ready", minutes(5), {
        groups: [group(), group({ styleKey: "other", elementCount: 3 })],
      });
      expect((await ws().getSheet({ userId: user, sheetId: sheet.id }))?.groupCount).toBe(
        2,
      );

      await queue().submit({ userId: user, sheetId: sheet.id, now: minutes(10) });
      await claimAndFinish(sheet.id, "ready", minutes(11), {
        groups: [group({ elementCount: 9 })],
      });
      const groups = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
      expect(groups).toHaveLength(1);
      expect(groups[0]?.elementCount).toBe(9);
    });

    it("US-03.3: a scale changed after the run started leaves the result flagged 'recalculate'", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      const claimed = await w.claimSheet(sheet.id, minutes(1));
      expect(claimed.scaleRatio).toBe(100);
      await ws().setSheetScale({
        userId: user,
        sheetId: sheet.id,
        ratio: 200,
        now: minutes(2),
      });
      await queue().finish({
        sheetId: sheet.id,
        outcome: "ready",
        scaleRatio: 100,
        now: minutes(3),
        result: { groups: [group()] },
      });
      expect(await ws().getSheet({ userId: user, sheetId: sheet.id })).toMatchObject({
        status: "ready",
        scaleRatio: 200,
        needsRecalc: true,
      });

      // Processing it again with the new scale clears the flag, at no cost.
      await queue().submit({ userId: user, sheetId: sheet.id, now: minutes(4) });
      await w.claimSheet(sheet.id, minutes(5));
      await queue().finish({
        sheetId: sheet.id,
        outcome: "ready",
        scaleRatio: 200,
        now: minutes(6),
        result: { groups: [group()] },
      });
      expect(await ws().getSheet({ userId: user, sheetId: sheet.id })).toMatchObject({
        needsRecalc: false,
      });
      expect(await available(user)).toBe(4);
    });

    it("a sheet that is not being processed is refused and nothing changes", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      const attempt = (outcome: "ready" | "failed") =>
        queue().finish({
          sheetId: sheet.id,
          outcome,
          scaleRatio: 100,
          now: minutes(5),
          result: {},
        });
      expect(await attempt("ready")).toEqual({ ok: false, reason: "not_processing" });
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      expect(await attempt("failed")).toEqual({ ok: false, reason: "not_processing" });
      expect(await statusOf(user, sheet.id)).toBe("queued");
      expect(await available(user)).toBe(4);
      expect(
        await queue().finish({
          sheetId: randomUUID(),
          outcome: "ready",
          scaleRatio: 100,
          now: minutes(5),
          result: {},
        }),
      ).toEqual({ ok: false, reason: "not_found" });
    });
  });

  inOwnHarness(title("sweep"), create, (w) => {
    const { queue, trialUser, sheetsOf, oneSheet, available, statusOf, claimAndFinish } =
      w;

    it("US-04.5: processing for more than 5 minutes fails the sheet and gives it back", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      await queue().claimNext({ now: minutes(10), perUser: 3 });
      expect(await available(user)).toBe(4);

      // 4 minutes in: not stuck yet.
      expect(
        await queue().sweepStuck({ before: minutes(9), limit: 100, now: minutes(14) }),
      ).toBe(0);
      expect(await statusOf(user, sheet.id)).toBe("processing");

      // 6 minutes in: stuck.
      expect(
        await queue().sweepStuck({ before: minutes(11), limit: 100, now: minutes(16) }),
      ).toBe(1);
      expect(await statusOf(user, sheet.id)).toBe("failed");
      expect(await available(user)).toBe(5);

      // The late executor cannot turn it into a free ready sheet.
      expect(
        await queue().finish({
          sheetId: sheet.id,
          outcome: "ready",
          scaleRatio: 100,
          now: minutes(17),
          result: {},
        }),
      ).toEqual({ ok: false, reason: "not_processing" });
      expect(await statusOf(user, sheet.id)).toBe("failed");
      expect(await available(user)).toBe(5);
    });

    it("a stuck re-run of a paid sheet fails but stays paid", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: sheet.id, now: T0 });
      await claimAndFinish(sheet.id, "ready", minutes(5), { groups: [group()] });
      await queue().submit({ userId: user, sheetId: sheet.id, now: minutes(20) });
      await queue().claimNext({ now: minutes(21), perUser: 3 });
      await queue().sweepStuck({ before: minutes(30), limit: 100, now: minutes(31) });
      expect(await statusOf(user, sheet.id)).toBe("failed");
      expect(await available(user)).toBe(4);
    });

    it("queued sheets and sheets claimed after the limit are left alone, and `limit` is honoured", async () => {
      const user = await trialUser(5);
      const { sheets } = await sheetsOf(user, [page(1), page(2), page(3)]);
      for (const [i, sheet] of sheets.entries()) {
        await queue().submit({ userId: user, sheetId: sheet.id, now: minutes(i) });
      }
      const a = await queue().claimNext({ now: minutes(50), perUser: 9 });
      const b = await queue().claimNext({ now: minutes(51), perUser: 9 });
      // Nothing is older than minute 40: the claimed ones and the queued one stay as they are.
      expect(
        await queue().sweepStuck({ before: minutes(40), limit: 100, now: minutes(60) }),
      ).toBe(0);
      expect(await statusOf(user, a?.sheetId ?? "")).toBe("processing");
      expect(await statusOf(user, sheets[2]?.id ?? "")).toBe("queued");
      // Both claimed sheets are stuck by minute 60, but only one may be swept per call.
      expect(
        await queue().sweepStuck({ before: minutes(55), limit: 1, now: minutes(60) }),
      ).toBe(1);
      expect(await statusOf(user, a?.sheetId ?? "")).toBe("failed");
      expect(await statusOf(user, b?.sheetId ?? "")).toBe("processing");
    });
  });

  inOwnHarness(title("depth"), create, (w) => {
    const { queue, trialUser, sheetsOf } = w;

    it("counts queued and processing sheets", async () => {
      expect(await queue().depth()).toEqual({ queued: 0, processing: 0 });
      const user = await trialUser(5);
      const { sheets } = await sheetsOf(user, [page(1), page(2)]);
      for (const sheet of sheets) {
        await queue().submit({ userId: user, sheetId: sheet.id, now: minutes(60) });
      }
      expect(await queue().depth()).toEqual({ queued: 2, processing: 0 });
      await queue().claimNext({ now: minutes(61), perUser: 3 });
      expect(await queue().depth()).toEqual({ queued: 1, processing: 1 });
    });
  });
}
