import { describe, expect, it } from "vitest";
import { vectorA2 } from "../../fixtures/sheets";
import { MINUTE } from "../support/documents-world";
import { processingWorld } from "../support/processing-world";

async function oneSheet(w: ReturnType<typeof processingWorld>, userId: string) {
  const made = await w.sheetsFrom(userId, vectorA2());
  const sheet = made.sheets[0];
  if (!sheet) throw new Error("a sheet was expected");
  return { ...made, sheet };
}

describe("asking for a sheet to be processed (US-04 criterion 5, US-08 criteria 5 to 7)", () => {
  it("queues the sheet and takes one from the balance; asking again changes nothing", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { sheet } = await oneSheet(w, user);

    const first = await w.processing.request({ userId: user, sheetId: sheet.id });
    expect(first).toMatchObject({ ok: true, charged: true, sheet: { status: "queued" } });
    expect(await w.balanceOf(user)).toBe(4);

    const second = await w.processing.request({ userId: user, sheetId: sheet.id });
    expect(second).toMatchObject({
      ok: true,
      charged: false,
      sheet: { status: "queued" },
    });
    expect(await w.balanceOf(user)).toBe(4);
  });

  it("T-06: three requests at once for one sheet with a balance of one charge it once", async () => {
    const w = processingWorld();
    const user = await w.trialUser(1);
    const { sheet } = await oneSheet(w, user);
    const results = await Promise.all(
      [1, 2, 3].map(() => w.processing.request({ userId: user, sheetId: sheet.id })),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect(results.filter((r) => r.ok && r.charged)).toHaveLength(1);
    expect(await w.balanceOf(user)).toBe(0);
    await w.executor.drain();
    expect(await w.balanceOf(user)).toBe(0);
    expect(await w.statusOf(user, sheet.id)).toBe("ready");
  });

  it("T-06: three different sheets with a balance of one: one is queued, two are refused", async () => {
    const w = processingWorld();
    const user = await w.trialUser(1);
    const sheets = [
      (await oneSheet(w, user)).sheet,
      (await oneSheet(w, user)).sheet,
      (await oneSheet(w, user)).sheet,
    ];
    const results = await Promise.all(
      sheets.map((sheet) => w.processing.request({ userId: user, sheetId: sheet.id })),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "no_balance")).toHaveLength(2);
  });

  it("US-08.6: the 6th sheet of a 5-sheet trial is refused with the trial's own message data, and quota_reached says 'trial'", async () => {
    const w = processingWorld({ trialSheets: 5 });
    const user = await w.trialUser(5);
    const { sheets } = await w.sheetsFrom(
      user,
      new Uint8Array(0).length ? vectorA2() : vectorA2(),
    );
    for (let i = 0; i < 4; i += 1) {
      const next = await oneSheet(w, user);
      expect(
        await w.processing.request({ userId: user, sheetId: next.sheet.id }),
      ).toMatchObject({ ok: true });
    }
    const fifth = sheets[0];
    if (!fifth) throw new Error("a sheet was expected");
    expect(await w.processing.request({ userId: user, sheetId: fifth.id })).toMatchObject(
      {
        ok: true,
      },
    );
    expect(await w.balanceOf(user)).toBe(0);

    const sixth = await oneSheet(w, user);
    const refused = await w.processing.request({ userId: user, sheetId: sixth.sheet.id });
    expect(refused).toEqual({
      ok: false,
      reason: "no_balance",
      kind: "trial",
      trialUsedUp: true,
      trialSheets: 5,
    });
    expect(w.events.named("quota_reached").map((e) => e.props)).toEqual([
      { kind: "trial" },
    ]);
    expect(await w.statusOf(user, sixth.sheet.id)).toBe("uploaded");
  });

  it("US-08.5: with a zero balance after the trial expired, the plain 'no sheets' answer, kind trial", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { sheet } = await oneSheet(w, user);
    w.advance(15 * 24 * 60 * MINUTE);
    expect(await w.processing.request({ userId: user, sheetId: sheet.id })).toMatchObject(
      {
        ok: false,
        reason: "no_balance",
        kind: "trial",
        trialUsedUp: false,
      },
    );
    expect(w.events.named("quota_reached").map((e) => e.props)).toEqual([
      { kind: "trial" },
    ]);
  });

  it("US-08.5: after a purchase is used up, quota_reached carries the kind of the purchase", async () => {
    const w = processingWorld();
    const user = w.newUser();
    await w.store.ledger.grantLot({
      userId: user,
      origin: "pass",
      sheets: 1,
      expiresAt: new Date(w.now.getTime() + 90 * 24 * 60 * MINUTE),
      now: w.now,
    });
    const first = await oneSheet(w, user);
    const second = await oneSheet(w, user);
    expect(
      await w.processing.request({ userId: user, sheetId: first.sheet.id }),
    ).toMatchObject({
      ok: true,
    });
    expect(
      await w.processing.request({ userId: user, sheetId: second.sheet.id }),
    ).toMatchObject({
      ok: false,
      reason: "no_balance",
      kind: "pass",
      trialUsedUp: false,
    });
    expect(w.events.named("quota_reached").map((e) => e.props)).toEqual([
      { kind: "pass" },
    ]);
  });

  it("refuses a sheet without a scale, a sheet of another user and a sheet that does not exist, charging nobody", async () => {
    const w = processingWorld();
    const owner = await w.trialUser(5);
    const other = await w.trialUser(5);
    const made = await w.sheetsFrom(owner, vectorA2(), { scale: null });
    const sheet = made.sheets[0];
    if (!sheet) throw new Error("a sheet was expected");
    expect(await w.processing.request({ userId: owner, sheetId: sheet.id })).toEqual({
      ok: false,
      reason: "scale_required",
    });
    expect(await w.processing.request({ userId: other, sheetId: sheet.id })).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(
      await w.processing.request({
        userId: owner,
        sheetId: "00000000-0000-4000-8000-000000000000",
      }),
    ).toEqual({ ok: false, reason: "not_found" });
    expect(await w.balanceOf(owner)).toBe(5);
    expect(await w.balanceOf(other)).toBe(5);
    expect(w.events.named("quota_reached")).toHaveLength(0);
  });

  it("US-08.12: a frozen account cannot start a new sheet", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { sheet } = await oneSheet(w, user);
    w.store.setFrozen(user, true);
    expect(await w.processing.request({ userId: user, sheetId: sheet.id })).toEqual({
      ok: false,
      reason: "frozen",
    });
    expect(await w.balanceOf(user)).toBe(5);
  });

  it("T-07: limits requests to 60 an hour per user and says when to try again", async () => {
    const w = processingWorld({ requestsPerHour: 3 });
    const user = await w.trialUser(5);
    const { sheet } = await oneSheet(w, user);
    for (let i = 0; i < 3; i += 1) {
      expect(
        await w.processing.request({ userId: user, sheetId: sheet.id }),
      ).toMatchObject({
        ok: true,
      });
    }
    const limited = await w.processing.request({ userId: user, sheetId: sheet.id });
    expect(limited).toMatchObject({ ok: false, reason: "rate_limited" });
    if (limited.ok || limited.reason !== "rate_limited") throw new Error("unreachable");
    expect(limited.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(limited.retryAfterSeconds).toBeLessThanOrEqual(3600);
    // Another account is not affected by this one's limit.
    const other = await w.trialUser(5);
    const theirs = await oneSheet(w, other);
    expect(
      await w.processing.request({ userId: other, sheetId: theirs.sheet.id }),
    ).toMatchObject({
      ok: true,
    });
  });
});

describe("the state of a project's sheets, for the page that polls it (US-04 criterion 5)", () => {
  it("lists the sheets of the user's own project with their current state", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { projectId, sheet } = await oneSheet(w, user);
    const before = await w.processing.projectSheets({ userId: user, projectId });
    expect(before).toMatchObject({ ok: true });
    if (!before.ok) throw new Error("unreachable");
    expect(before.sheets.map((s) => s.status)).toEqual(["uploaded"]);

    await w.processing.request({ userId: user, sheetId: sheet.id });
    const queued = await w.processing.projectSheets({ userId: user, projectId });
    if (!queued.ok) throw new Error("unreachable");
    expect(queued.sheets[0]?.status).toBe("queued");

    await w.executor.drain();
    const done = await w.processing.projectSheets({ userId: user, projectId });
    if (!done.ok) throw new Error("unreachable");
    expect(done.sheets[0]).toMatchObject({
      status: "ready",
      groupCount: 3,
      elementCount: 3,
    });
  });

  it("US-02.6: another user's project is 'not found', never an empty list", async () => {
    const w = processingWorld();
    const owner = await w.trialUser(5);
    const other = await w.trialUser(5);
    const { projectId } = await oneSheet(w, owner);
    expect(await w.processing.projectSheets({ userId: other, projectId })).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("is limited too: a runaway client cannot hammer the database", async () => {
    const w = processingWorld({ statusReadsPerHour: 2 });
    const user = await w.trialUser(5);
    const { projectId } = await oneSheet(w, user);
    for (let i = 0; i < 2; i += 1) {
      expect(await w.processing.projectSheets({ userId: user, projectId })).toMatchObject(
        {
          ok: true,
        },
      );
    }
    expect(await w.processing.projectSheets({ userId: user, projectId })).toMatchObject({
      ok: false,
      reason: "rate_limited",
    });
  });
});

describe("the sweep (US-04 criterion 5: nothing stays 'processing' for ever)", () => {
  it("fails sheets processing for more than 5 minutes, gives them back and counts them", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const { sheet } = await oneSheet(w, user);
    await w.processing.request({ userId: user, sheetId: sheet.id });
    await w.store.processing.claimNext({ now: w.now, perUser: 3 });

    w.advance(4 * MINUTE);
    expect(await w.processing.sweepStuck({ limit: 100 })).toBe(0);
    expect(await w.statusOf(user, sheet.id)).toBe("processing");

    w.advance(2 * MINUTE);
    expect(await w.processing.sweepStuck({ limit: 100 })).toBe(1);
    expect(await w.statusOf(user, sheet.id)).toBe("failed");
    expect(await w.balanceOf(user)).toBe(5);
    expect(w.events.named("sheet_processing_failed").map((e) => e.props)).toEqual([
      { reason: "stuck" },
    ]);
    expect(await w.processing.sweepStuck({ limit: 100 })).toBe(0);
  });
});
