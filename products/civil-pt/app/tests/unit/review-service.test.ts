import { describe, expect, it } from "vitest";
import { vectorA2 } from "../../fixtures/sheets";
import { MINUTE } from "../support/documents-world";
import { reviewWorld } from "../support/review-world";

async function setup() {
  const w = reviewWorld();
  const user = await w.trialUser(5);
  const made = await w.processed(user);
  return { w, user, ...made };
}

describe("US-05 review: accepting and rejecting groups", () => {
  it("US-05.1: accepting a group confirms it and reports '1 de 3' with one group_confirmed event", async () => {
    const { w, user, sheetId, groups } = await setup();
    const result = await w.review.setGroupState({
      userId: user,
      sheetId,
      groupId: groups[0]?.id ?? "",
      state: "confirmed",
    });
    expect(result).toMatchObject({
      ok: true,
      confirmed: 1,
      total: 3,
      group: { id: groups[0]?.id, reviewState: "confirmed" },
    });
    expect(w.eventsNamed("group_confirmed").map((e) => e.props)).toEqual([
      { type: "area", unit: "m2" },
    ]);
  });

  it("US-05.1: the event carries the type and the unit of what the group measures", async () => {
    const { w, user, sheetId, groups } = await setup();
    const line = groups.find((g) => g.kind === "length");
    expect(line).toBeDefined();
    await w.review.setGroupState({
      userId: user,
      sheetId,
      groupId: line?.id ?? "",
      state: "confirmed",
    });
    await w.review.setGroupState({
      userId: user,
      sheetId,
      groupId: line?.id ?? "",
      state: "rejected",
    });
    expect(w.eventsNamed("group_confirmed").map((e) => e.props)).toEqual([
      { type: "length", unit: "m" },
    ]);
    expect(w.eventsNamed("group_rejected").map((e) => e.props)).toEqual([
      { type: "length", unit: "m" },
    ]);
  });

  it("US-05.2: setting a state the group already has, or resetting it, records no event", async () => {
    const { w, user, sheetId, groups } = await setup();
    const set = (state: "pending" | "confirmed" | "rejected") =>
      w.review.setGroupState({
        userId: user,
        sheetId,
        groupId: groups[0]?.id ?? "",
        state,
      });
    await set("confirmed");
    await set("confirmed");
    await set("pending");
    expect(w.eventsNamed("group_confirmed")).toHaveLength(1);
    expect(w.eventsNamed("group_rejected")).toHaveLength(0);
  });

  it("US-05.2: a rejected group stays on the sheet with its quantity", async () => {
    const { w, user, sheetId, groups } = await setup();
    await w.review.setGroupState({
      userId: user,
      sheetId,
      groupId: groups[0]?.id ?? "",
      state: "rejected",
    });
    const after = await w.store.workspace.listSheetGroups({ userId: user, sheetId });
    expect(after).toHaveLength(3);
    expect(after[0]).toMatchObject({
      id: groups[0]?.id,
      reviewState: "rejected",
      areaM2: groups[0]?.areaM2,
    });
  });

  it("SR-01: another user's sheet and group are 'not found' and change nothing", async () => {
    const { w, sheetId, groups } = await setup();
    const stranger = await w.trialUser(5);
    expect(
      await w.review.setGroupState({
        userId: stranger,
        sheetId,
        groupId: groups[0]?.id ?? "",
        state: "confirmed",
      }),
    ).toEqual({ ok: false, reason: "not_found" });
    expect(w.eventsNamed("group_confirmed")).toHaveLength(0);
  });

  it("T-07: limits the review actions per user and hour, without recording the refused one", async () => {
    const w = reviewWorld({ review: { actionsPerHour: 2 } });
    const user = await w.trialUser(5);
    const { sheetId, groups } = await w.processed(user);
    const set = (i: number) =>
      w.review.setGroupState({
        userId: user,
        sheetId,
        groupId: groups[i]?.id ?? "",
        state: "confirmed",
      });
    expect((await set(0)).ok).toBe(true);
    expect((await set(1)).ok).toBe(true);
    const third = await set(2);
    expect(third).toMatchObject({ ok: false, reason: "rate_limited" });
    expect(w.eventsNamed("group_confirmed")).toHaveLength(2);
    // An hour later the window has moved.
    w.advance(61 * MINUTE);
    expect((await set(2)).ok).toBe(true);
  });
});

describe("US-05 review: the page's view", () => {
  it("US-05.1: gives the sheet, its groups with ids, the file name and the answer so far", async () => {
    const { w, user, sheetId, groups, projectId, documentId } = await setup();
    const view = await w.review.view({ userId: user, sheetId });
    expect(view).toMatchObject({
      fileName: "planta.pdf",
      projectName: "Obra",
      projectId,
      documentId,
      trustAnswer: null,
      sheet: { id: sheetId, status: "ready", groupCount: 3, confirmedCount: 0 },
    });
    expect(view?.groups.map((g) => g.id)).toEqual(groups.map((g) => g.id));
    expect(view?.groups[0]).toMatchObject({ kind: "area", reviewState: "pending" });
  });

  it("US-02.6: another user gets nothing, not even that the sheet exists", async () => {
    const { w, sheetId } = await setup();
    const stranger = await w.trialUser(5);
    expect(await w.review.view({ userId: stranger, sheetId })).toBeNull();
  });

  it("never exposes a storage path or an owner id", async () => {
    const { w, user, sheetId } = await setup();
    const text = JSON.stringify(await w.review.view({ userId: user, sheetId }));
    expect(text).not.toContain(user);
    expect(text).not.toMatch(/\.rgeo|storage|geometry/);
  });
});

describe("US-05.3 and US-05.4: the trust question and the activation", () => {
  it("US-05.3: 'Sim' with 3 confirmed groups records the answer and activates the account, once", async () => {
    const { w, user, sheetId, groups } = await setup();
    await w.confirm(user, sheetId, groups, 3);
    w.advance(5 * MINUTE);
    const result = await w.review.answerTrust({ userId: user, sheetId, answer: "yes" });
    expect(result).toEqual({ ok: true, activated: true, sample: false });
    expect(w.eventsNamed("trust_check_answered").map((e) => e.props)).toEqual([
      { answer: "yes", sample: false },
    ]);
    const activation = w.eventsNamed("activation_reached");
    expect(activation).toHaveLength(1);
    // The seconds since the PDF was registered: the processing and the review took 5 minutes.
    expect(activation[0]?.props).toEqual({
      seconds_since_upload: 300,
      sample: false,
    });
  });

  it("US-05.3: a second sheet answered 'Sim' records the answer but not a second activation", async () => {
    const { w, user, sheetId, groups } = await setup();
    await w.confirm(user, sheetId, groups, 3);
    await w.review.answerTrust({ userId: user, sheetId, answer: "yes" });
    const second = await w.processed(user);
    await w.confirm(user, second.sheetId, second.groups, 3);
    const result = await w.review.answerTrust({
      userId: user,
      sheetId: second.sheetId,
      answer: "yes",
    });
    expect(result).toMatchObject({ ok: true, activated: false });
    expect(w.eventsNamed("trust_check_answered")).toHaveLength(2);
    expect(w.eventsNamed("activation_reached")).toHaveLength(1);
  });

  it("US-05.3: 'Não' and fewer than 3 confirmed groups record the answer and never activate", async () => {
    const { w, user, sheetId, groups } = await setup();
    await w.confirm(user, sheetId, groups, 3);
    expect(
      await w.review.answerTrust({ userId: user, sheetId, answer: "no" }),
    ).toMatchObject({ ok: true, activated: false });
    const second = await w.processed(user);
    await w.confirm(user, second.sheetId, second.groups, 2);
    expect(
      await w.review.answerTrust({
        userId: user,
        sheetId: second.sheetId,
        answer: "yes",
      }),
    ).toMatchObject({ ok: true, activated: false });
    expect(w.eventsNamed("trust_check_answered")).toHaveLength(2);
    expect(w.eventsNamed("activation_reached")).toHaveLength(0);
  });

  it("US-05.4: on the sample project the answer is recorded as a sample and does not activate", async () => {
    const { w, user, sheetId, groups, projectId } = await setup();
    w.store.workspace.markSample(projectId);
    await w.confirm(user, sheetId, groups, 3);
    const result = await w.review.answerTrust({ userId: user, sheetId, answer: "yes" });
    expect(result).toEqual({ ok: true, activated: false, sample: true });
    expect(w.eventsNamed("trust_check_answered").map((e) => e.props)).toEqual([
      { answer: "yes", sample: true },
    ]);
    expect(w.eventsNamed("activation_reached")).toHaveLength(0);
  });

  it("US-05.3: one answer per sheet: the second says what was answered and records nothing", async () => {
    const { w, user, sheetId, groups } = await setup();
    await w.confirm(user, sheetId, groups, 3);
    await w.review.answerTrust({ userId: user, sheetId, answer: "almost" });
    expect(await w.review.answerTrust({ userId: user, sheetId, answer: "no" })).toEqual({
      ok: false,
      reason: "already_answered",
      answer: "almost",
    });
    expect(w.eventsNamed("trust_check_answered")).toHaveLength(1);
    expect((await w.review.view({ userId: user, sheetId }))?.trustAnswer).toBe("almost");
  });

  it("T-07: limits the answers per user and hour", async () => {
    const w = reviewWorld({ review: { trustPerHour: 1 } });
    const user = await w.trialUser(5);
    const first = await w.processed(user);
    const second = await w.processed(user);
    expect(
      (
        await w.review.answerTrust({
          userId: user,
          sheetId: first.sheetId,
          answer: "yes",
        })
      ).ok,
    ).toBe(true);
    expect(
      await w.review.answerTrust({
        userId: user,
        sheetId: second.sheetId,
        answer: "yes",
      }),
    ).toMatchObject({ ok: false, reason: "rate_limited" });
  });
});

describe("US-05.7: giving a sheet back", () => {
  it("returns the sheet to the balance, marks it, and records one event", async () => {
    const { w, user, sheetId } = await setup();
    expect(await w.balanceOf(user)).toBe(4);
    const result = await w.review.returnCredit({ userId: user, sheetId });
    expect(result).toMatchObject({
      ok: true,
      already: false,
      sheet: { id: sheetId, creditReturned: true, status: "ready" },
    });
    expect(await w.balanceOf(user)).toBe(5);
    expect(w.eventsNamed("sheet_credit_returned").map((e) => e.props)).toEqual([
      { reason: "not_working" },
    ]);
  });

  it("asking again is not an error and records no second event", async () => {
    const { w, user, sheetId } = await setup();
    await w.review.returnCredit({ userId: user, sheetId });
    expect(await w.review.returnCredit({ userId: user, sheetId })).toMatchObject({
      ok: true,
      already: true,
    });
    expect(w.eventsNamed("sheet_credit_returned")).toHaveLength(1);
    expect(await w.balanceOf(user)).toBe(5);
  });

  it("a sheet with a confirmed group is refused: nothing is returned, no event", async () => {
    const { w, user, sheetId, groups } = await setup();
    await w.confirm(user, sheetId, groups, 1);
    expect(await w.review.returnCredit({ userId: user, sheetId })).toEqual({
      ok: false,
      reason: "has_confirmed",
    });
    expect(await w.balanceOf(user)).toBe(4);
    expect(w.eventsNamed("sheet_credit_returned")).toHaveLength(0);
  });

  it("at most 3 sheets per lot", async () => {
    const w = reviewWorld();
    const user = await w.trialUser(5);
    const sheets = [];
    for (let i = 0; i < 4; i += 1) sheets.push(await w.processed(user));
    for (const sheet of sheets.slice(0, 3)) {
      expect(
        (await w.review.returnCredit({ userId: user, sheetId: sheet.sheetId })).ok,
      ).toBe(true);
    }
    expect(
      await w.review.returnCredit({ userId: user, sheetId: sheets[3]?.sheetId ?? "" }),
    ).toEqual({ ok: false, reason: "return_limit" });
    expect(w.eventsNamed("sheet_credit_returned")).toHaveLength(3);
  });

  it("T-07: limits the returns per user and hour", async () => {
    const w = reviewWorld({ review: { returnsPerHour: 1 } });
    const user = await w.trialUser(5);
    const first = await w.processed(user);
    const second = await w.processed(user);
    expect(
      (await w.review.returnCredit({ userId: user, sheetId: first.sheetId })).ok,
    ).toBe(true);
    expect(
      await w.review.returnCredit({ userId: user, sheetId: second.sheetId }),
    ).toMatchObject({ ok: false, reason: "rate_limited" });
  });
});

describe("US-05: the signed URL of the geometry package", () => {
  it("gives a short-lived URL into the private geometry bucket for a processed sheet", async () => {
    const { w, user, sheetId } = await setup();
    const result = await w.review.geometryUrl({ userId: user, sheetId });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.url).toContain("/api/dev/storage/geometry/");
    expect(result.url).toContain(`${sheetId}.rgeo`);
    expect(result.expiresAt.getTime() - w.now.getTime()).toBeLessThanOrEqual(600_000);
    // The object really is there: the executor stored it under that path.
    const path = new URL(result.url, "http://x").pathname.replace(
      "/api/dev/storage/geometry/",
      "",
    );
    expect(await w.storage.get({ bucket: "geometry", path })).not.toBeNull();
  });

  it("is 'not found' for another user's sheet and for a sheet that was not measured", async () => {
    const { w, sheetId } = await setup();
    const stranger = await w.trialUser(5);
    expect(await w.review.geometryUrl({ userId: stranger, sheetId })).toEqual({
      ok: false,
      reason: "not_found",
    });
    const fresh = await w.sheetsFrom(stranger, vectorA2());
    expect(
      await w.review.geometryUrl({
        userId: stranger,
        sheetId: fresh.sheets[0]?.id ?? "",
      }),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("T-07: limits the URLs per user and hour", async () => {
    const w = reviewWorld({ review: { geometryUrlsPerHour: 1 } });
    const user = await w.trialUser(5);
    const { sheetId } = await w.processed(user);
    expect((await w.review.geometryUrl({ userId: user, sheetId })).ok).toBe(true);
    expect(await w.review.geometryUrl({ userId: user, sheetId })).toMatchObject({
      ok: false,
      reason: "rate_limited",
    });
  });
});
