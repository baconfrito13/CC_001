import { expect, it } from "vitest";
import type { SheetGroupRecord } from "@/lib/data/types";
import { minutes, T0 } from "./ledger.contract";
import { group, inOwnHarness, lineGroup } from "./processing.contract";

/**
 * The review contract (slice S-05, US-05): accepting and rejecting groups, the trust question
 * and the activation, and giving a sheet back. The same scenarios run against the in-memory
 * store and the SQL functions of the migration (and, in `npm run test:pg`, a real Postgres).
 */
export function defineReviewContract(
  label: string,
  create: () => Promise<import("./harness").Harness>,
) {
  const title = (part: string) => `review contract (${part}): ${label}`;

  /** Three kinds of group: two areas and a line, like the sheets of the e2e suite. */
  const threeGroups = () => [
    group(),
    group({
      styleKey: "#00aa00|-|0.35|@0",
      stroke: "#00aa00",
      areaM2: 7.07,
      perimeterM: 9.42,
      elementCount: 1,
    }),
    lineGroup(),
  ];

  inOwnHarness(title("groups"), create, (w) => {
    const { h, queue, ws, trialUser, oneSheet, claimAndFinish } = w;
    const review = () => h().store.review;

    /** A user with a ready sheet that has `groups` (all pending). */
    const readySheet = async (groups = threeGroups(), trial = 5) => {
      const user = await trialUser(trial);
      const made = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: made.sheet.id, now: T0 });
      await claimAndFinish(made.sheet.id, "ready", minutes(5), {
        elementCount: 5,
        groups,
      });
      const listed = await ws().listSheetGroups({ userId: user, sheetId: made.sheet.id });
      return { user, ...made, groups: listed };
    };
    const set = (
      user: string,
      sheetId: string,
      group: SheetGroupRecord | undefined,
      state: "pending" | "confirmed" | "rejected",
      now = minutes(10),
    ) =>
      review().setGroupState({
        userId: user,
        sheetId,
        groupId: group?.id ?? "00000000-0000-4000-8000-000000000000",
        state,
        now,
      });

    it("US-05.1: every group of a processed sheet has an id and starts pending", async () => {
      const { groups, user, sheet } = await readySheet();
      expect(groups).toHaveLength(3);
      expect(new Set(groups.map((g) => g.id)).size).toBe(3);
      expect(groups.every((g) => g.reviewState === "pending")).toBe(true);
      expect(await ws().getSheet({ userId: user, sheetId: sheet.id })).toMatchObject({
        groupCount: 3,
        confirmedCount: 0,
        creditReturned: false,
      });
    });

    it("US-05.1: accepting a group confirms it and counts it: '1 de 3 confirmados'", async () => {
      const { groups, user, sheet } = await readySheet();
      const result = await set(user, sheet.id, groups[0], "confirmed");
      expect(result).toMatchObject({
        ok: true,
        changed: true,
        previous: "pending",
        confirmed: 1,
        total: 3,
        group: { id: groups[0]?.id, reviewState: "confirmed" },
      });
      expect(
        (await ws().getSheet({ userId: user, sheetId: sheet.id }))?.confirmedCount,
      ).toBe(1);
      const listed = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
      expect(listed.map((g) => g.reviewState)).toEqual([
        "confirmed",
        "pending",
        "pending",
      ]);
    });

    it("US-05.1: setting the state a group already has changes nothing", async () => {
      const { groups, user, sheet } = await readySheet();
      await set(user, sheet.id, groups[0], "confirmed");
      expect(await set(user, sheet.id, groups[0], "confirmed")).toMatchObject({
        ok: true,
        changed: false,
        previous: "confirmed",
        confirmed: 1,
      });
    });

    it("US-05.2: a rejected group leaves the confirmed count, keeps its row and its quantity, and can be restored", async () => {
      const { groups, user, sheet } = await readySheet();
      const [first, second] = groups;
      await set(user, sheet.id, first, "confirmed");
      await set(user, sheet.id, second, "confirmed");
      const rejected = await set(user, sheet.id, first, "rejected");
      expect(rejected).toMatchObject({ ok: true, previous: "confirmed", confirmed: 1 });

      const after = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
      const same = after.find((g) => g.id === first?.id);
      expect(same).toMatchObject({
        reviewState: "rejected",
        elementCount: first?.elementCount,
        areaM2: first?.areaM2,
        perimeterM: first?.perimeterM,
      });
      expect(after).toHaveLength(3);

      expect(await set(user, sheet.id, first, "pending")).toMatchObject({
        ok: true,
        previous: "rejected",
        confirmed: 1,
      });
      expect(await set(user, sheet.id, first, "confirmed")).toMatchObject({
        ok: true,
        confirmed: 2,
      });
    });

    it("US-05.2: only the three review states exist", async () => {
      const { groups, user, sheet } = await readySheet();
      await expect(
        review().setGroupState({
          userId: user,
          sheetId: sheet.id,
          groupId: groups[0]?.id ?? "",
          // reason: proving that a state outside the type is refused at run time
          state: "done" as unknown as "confirmed",
          now: minutes(10),
        }),
      ).rejects.toThrow();
    });

    it("US-02.6 / SR-01: another user's sheet or group is 'not found', and nothing changes", async () => {
      const { groups, user, sheet } = await readySheet();
      const other = await trialUser(5);
      expect(await set(other, sheet.id, groups[0], "confirmed")).toEqual({
        ok: false,
        reason: "not_found",
      });
      expect(
        await review().returnSheet({
          userId: other,
          sheetId: sheet.id,
          now: minutes(10),
        }),
      ).toEqual({ ok: false, reason: "not_found" });
      expect(
        await review().answerTrust({
          userId: other,
          sheetId: sheet.id,
          answer: "yes",
          now: minutes(10),
        }),
      ).toEqual({ ok: false, reason: "not_found" });
      expect(
        (await ws().listSheetGroups({ userId: user, sheetId: sheet.id })).map(
          (g) => g.reviewState,
        ),
      ).toEqual(["pending", "pending", "pending"]);
    });

    it("SR-01: a group of another sheet of the same user is 'not found' under this sheet", async () => {
      const first = await readySheet();
      const second = await oneSheet(first.user);
      await queue().submit({ userId: first.user, sheetId: second.sheet.id, now: T0 });
      await claimAndFinish(second.sheet.id, "ready", minutes(6), { groups: [group()] });
      const foreign = (
        await ws().listSheetGroups({ userId: first.user, sheetId: second.sheet.id })
      )[0];
      expect(await set(first.user, first.sheet.id, foreign, "confirmed")).toEqual({
        ok: false,
        reason: "not_found",
      });
    });

    it("US-05: a sheet that is not ready cannot be reviewed", async () => {
      const { groups, user, sheet } = await readySheet();
      // Asking for it again puts it back in the queue: its groups are about to be replaced.
      await queue().submit({ userId: user, sheetId: sheet.id, now: minutes(20) });
      expect(await set(user, sheet.id, groups[0], "confirmed")).toEqual({
        ok: false,
        reason: "not_reviewable",
      });
    });

    it("US-05.4 / US-05: processing a sheet again replaces its groups, which start pending", async () => {
      const { groups, user, sheet } = await readySheet();
      await set(user, sheet.id, groups[0], "confirmed");
      await queue().submit({ userId: user, sheetId: sheet.id, now: minutes(20) });
      await claimAndFinish(sheet.id, "ready", minutes(21), { groups: [group()] });
      const now = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
      expect(now).toHaveLength(1);
      expect(now[0]?.reviewState).toBe("pending");
      expect(now[0]?.id).not.toBe(groups[0]?.id);
      expect(await set(user, sheet.id, groups[0], "confirmed")).toEqual({
        ok: false,
        reason: "not_found",
      });
    });
  });

  inOwnHarness(title("trust question"), create, (w) => {
    const { h, queue, ws, trialUser, oneSheet, claimAndFinish } = w;
    const review = () => h().store.review;

    const readySheet = async (user: string, confirm: number, at = minutes(5)) => {
      const made = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: made.sheet.id, now: T0 });
      await claimAndFinish(made.sheet.id, "ready", at, { groups: threeGroups() });
      const groups = await ws().listSheetGroups({
        userId: user,
        sheetId: made.sheet.id,
      });
      for (const g of groups.slice(0, confirm)) {
        await review().setGroupState({
          userId: user,
          sheetId: made.sheet.id,
          groupId: g.id,
          state: "confirmed",
          now: at,
        });
      }
      return made;
    };
    const answer = (
      user: string,
      sheetId: string,
      value: "yes" | "almost" | "no",
      now = minutes(30),
    ) => review().answerTrust({ userId: user, sheetId, answer: value, now });

    it("US-05.3: 'Sim' on a real sheet with 3 confirmed groups activates the account, with the seconds since the upload", async () => {
      const user = await trialUser(5);
      const { sheet } = await readySheet(user, 3);
      expect(await h().activatedAt(user)).toBeNull();
      const result = await answer(user, sheet.id, "yes", minutes(30));
      // The document was registered at T0 (the harness uploads it then): 30 minutes before.
      expect(result).toEqual({
        ok: true,
        sample: false,
        confirmedGroups: 3,
        activated: true,
        secondsSinceUpload: 1800,
      });
      expect((await h().activatedAt(user))?.getTime()).toBe(minutes(30).getTime());
    });

    it("US-05.3: 'Quase' activates too, 'Não' does not", async () => {
      const almost = await trialUser(5);
      const a = await readySheet(almost, 3);
      expect(await answer(almost, a.sheet.id, "almost")).toMatchObject({
        ok: true,
        activated: true,
      });

      const no = await trialUser(5);
      const n = await readySheet(no, 3);
      expect(await answer(no, n.sheet.id, "no")).toMatchObject({
        ok: true,
        sample: false,
        confirmedGroups: 3,
        activated: false,
      });
      expect(await h().activatedAt(no)).toBeNull();
    });

    it("US-05.3: fewer than 3 confirmed groups never activate: the server counts them, not the browser", async () => {
      const user = await trialUser(5);
      const { sheet } = await readySheet(user, 2);
      expect(await answer(user, sheet.id, "yes")).toMatchObject({
        ok: true,
        confirmedGroups: 2,
        activated: false,
      });
      expect(await h().activatedAt(user)).toBeNull();
    });

    it("US-05.3: the activation happens once per account: a second sheet answered 'Sim' does not repeat it", async () => {
      const user = await trialUser(5);
      const first = await readySheet(user, 3);
      const second = await readySheet(user, 3, minutes(6));
      const one = await answer(user, first.sheet.id, "yes", minutes(30));
      const two = await answer(user, second.sheet.id, "yes", minutes(40));
      expect(one).toMatchObject({ ok: true, activated: true });
      expect(two).toMatchObject({ ok: true, activated: false });
      // The first activation stays: the date does not move.
      expect((await h().activatedAt(user))?.getTime()).toBe(minutes(30).getTime());
    });

    it("US-05.3: a 'Não' does not use up the activation: a later 'Sim' on another sheet still counts", async () => {
      const user = await trialUser(5);
      const first = await readySheet(user, 3);
      const second = await readySheet(user, 3, minutes(6));
      expect(await answer(user, first.sheet.id, "no")).toMatchObject({
        activated: false,
      });
      expect(await answer(user, second.sheet.id, "yes")).toMatchObject({
        activated: true,
      });
    });

    it("US-05.3: one answer per sheet: the second is refused and says what was answered", async () => {
      const user = await trialUser(5);
      const { sheet } = await readySheet(user, 3);
      expect(await review().trustAnswer({ userId: user, sheetId: sheet.id })).toBeNull();
      await answer(user, sheet.id, "almost");
      expect(await answer(user, sheet.id, "yes")).toEqual({
        ok: false,
        reason: "already_answered",
        answer: "almost",
      });
      expect(await review().trustAnswer({ userId: user, sheetId: sheet.id })).toBe(
        "almost",
      );
      const other = await trialUser(5);
      expect(await review().trustAnswer({ userId: other, sheetId: sheet.id })).toBeNull();
    });

    it("US-05.4: on the sample project the answer is recorded as a sample and never activates", async () => {
      const user = await trialUser(5);
      const sample = await oneSheet(user);
      await h().markSample(sample.project.id);
      await queue().submit({ userId: user, sheetId: sample.sheet.id, now: T0 });
      await claimAndFinish(sample.sheet.id, "ready", minutes(5), {
        groups: threeGroups(),
      });
      for (const g of await ws().listSheetGroups({
        userId: user,
        sheetId: sample.sheet.id,
      })) {
        await review().setGroupState({
          userId: user,
          sheetId: sample.sheet.id,
          groupId: g.id,
          state: "confirmed",
          now: minutes(6),
        });
      }
      expect(await answer(user, sample.sheet.id, "yes")).toMatchObject({
        ok: true,
        sample: true,
        confirmedGroups: 3,
        activated: false,
      });
      expect(await h().activatedAt(user)).toBeNull();

      // ...and the sample did not use up the account's one activation.
      const real = await readySheet(user, 3, minutes(7));
      expect(await answer(user, real.sheet.id, "yes")).toMatchObject({
        sample: false,
        activated: true,
      });
    });

    it("US-05.3: only a ready sheet can be answered", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      expect(await answer(user, sheet.id, "yes")).toEqual({
        ok: false,
        reason: "not_ready",
      });
    });

    it("US-05.3: two sheets answered at the same time activate the account once", async () => {
      const user = await trialUser(5);
      const first = await readySheet(user, 3);
      const second = await readySheet(user, 3, minutes(6));
      const results = await Promise.all([
        answer(user, first.sheet.id, "yes"),
        answer(user, second.sheet.id, "yes"),
      ]);
      expect(
        results.filter((r) => r.ok && r.activated),
        "exactly one answer activates",
      ).toHaveLength(1);
    });

    it("US-05.3: the same sheet answered twice at the same time records one answer and refuses the other cleanly", async () => {
      const user = await trialUser(5);
      const { sheet } = await readySheet(user, 3);
      // A double click, or two tabs: neither may end in an error, only in "already answered".
      const results = await Promise.all([
        answer(user, sheet.id, "yes"),
        answer(user, sheet.id, "almost"),
      ]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const refused = results.filter((r) => !r.ok);
      expect(refused).toHaveLength(1);
      expect(refused[0]).toMatchObject({ ok: false, reason: "already_answered" });
      const kept = await review().trustAnswer({ userId: user, sheetId: sheet.id });
      expect(["yes", "almost"]).toContain(kept);
    });
  });

  inOwnHarness(title("giving a sheet back"), create, (w) => {
    const { h, queue, ws, trialUser, oneSheet, available, claimAndFinish } = w;
    const review = () => h().store.review;

    const processed = async (user: string, at = minutes(5)) => {
      const made = await oneSheet(user);
      await queue().submit({ userId: user, sheetId: made.sheet.id, now: T0 });
      await claimAndFinish(made.sheet.id, "ready", at, { groups: threeGroups() });
      return made;
    };
    const giveBack = (user: string, sheetId: string, now = minutes(10)) =>
      review().returnSheet({ userId: user, sheetId, now });

    it("US-05.7: with no group confirmed, the sheet goes back to the lot and is marked 'sem grupos válidos'", async () => {
      const user = await trialUser(5);
      const { sheet } = await processed(user);
      expect(await available(user)).toBe(4);

      expect(await giveBack(user, sheet.id)).toEqual({ ok: true, already: false });
      expect(await available(user)).toBe(5);
      const record = await ws().getSheet({ userId: user, sheetId: sheet.id });
      expect(record).toMatchObject({ status: "ready", creditReturned: true });
      // Nothing of it can be counted: the pending groups were rejected, none deleted.
      const groups = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
      expect(groups).toHaveLength(3);
      expect(groups.every((g) => g.reviewState === "rejected")).toBe(true);
    });

    it("US-05.7: asking again is not an error and gives nothing back twice", async () => {
      const user = await trialUser(5);
      const { sheet } = await processed(user);
      await giveBack(user, sheet.id);
      expect(await giveBack(user, sheet.id)).toEqual({ ok: true, already: true });
      expect(await available(user)).toBe(5);
    });

    it("US-05.7: a sheet with a confirmed group does not go back", async () => {
      const user = await trialUser(5);
      const { sheet } = await processed(user);
      const [first] = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
      await review().setGroupState({
        userId: user,
        sheetId: sheet.id,
        groupId: first?.id ?? "",
        state: "confirmed",
        now: minutes(6),
      });
      expect(await giveBack(user, sheet.id)).toEqual({
        ok: false,
        reason: "has_confirmed",
      });
      expect(await available(user)).toBe(4);
      expect(
        (await ws().getSheet({ userId: user, sheetId: sheet.id }))?.creditReturned,
      ).toBe(false);
    });

    it("US-05.7: rejected groups do not count as confirmed", async () => {
      const user = await trialUser(5);
      const { sheet } = await processed(user);
      const [first] = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
      const set = (state: "confirmed" | "rejected") =>
        review().setGroupState({
          userId: user,
          sheetId: sheet.id,
          groupId: first?.id ?? "",
          state,
          now: minutes(6),
        });
      await set("confirmed");
      await set("rejected");
      expect(await giveBack(user, sheet.id)).toEqual({ ok: true, already: false });
    });

    it("US-05.7: the same sheet given back twice at the same time goes back once and answers the other 'already'", async () => {
      const user = await trialUser(5);
      const made = [];
      for (let i = 0; i < 3; i += 1)
        made.push((await processed(user, minutes(5 + i))).sheet);
      // A double click, or two tabs, on three sheets at once: the more the pairs, the likelier
      // the two calls of one pair really overlap on a real server.
      const results = await Promise.all(
        made.flatMap((sheet) => [giveBack(user, sheet.id), giveBack(user, sheet.id)]),
      );
      expect(results.every((r) => r.ok)).toBe(true);
      expect(results.filter((r) => r.ok && !r.already)).toHaveLength(3);
      expect(await available(user)).toBe(5);
    });

    it("US-05.7: a confirmation and a return of the same sheet at the same time never both win", async () => {
      const user = await trialUser(5);
      const made = [];
      for (let i = 0; i < 3; i += 1)
        made.push((await processed(user, minutes(5 + i))).sheet);
      const outcomes = await Promise.all(
        made.map(async (sheet) => {
          const [group] = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
          const [confirmed, returned] = await Promise.all([
            review().setGroupState({
              userId: user,
              sheetId: sheet.id,
              groupId: group?.id ?? "",
              state: "confirmed",
              now: minutes(11),
            }),
            giveBack(user, sheet.id, minutes(11)),
          ]);
          return { sheet, confirmed, returned };
        }),
      );
      for (const { sheet, confirmed, returned } of outcomes) {
        expect(
          confirmed.ok && returned.ok && !returned.already,
          "a returned sheet that has a confirmed group",
        ).toBe(false);
        // Whatever won, the sheet and its groups say the same thing.
        const record = await ws().getSheet({ userId: user, sheetId: sheet.id });
        const groups = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
        if (record?.creditReturned) {
          expect(groups.some((g) => g.reviewState === "confirmed")).toBe(false);
        }
      }
    });

    it("US-05.7: at most 3 sheets go back to the same lot", async () => {
      const user = await trialUser(5);
      const sheets = [];
      for (let i = 0; i < 4; i += 1)
        sheets.push((await processed(user, minutes(5 + i))).sheet);
      for (const sheet of sheets.slice(0, 3)) {
        expect(await giveBack(user, sheet.id)).toEqual({ ok: true, already: false });
      }
      const fourth = sheets[3];
      expect(await giveBack(user, fourth?.id ?? "")).toEqual({
        ok: false,
        reason: "return_limit",
      });
      // The 5 sheets of the trial: 4 used, 3 given back, one still charged.
      expect(await available(user)).toBe(4);
      expect(
        (await ws().getSheet({ userId: user, sheetId: fourth?.id ?? "" }))
          ?.creditReturned,
      ).toBe(false);
    });

    it("US-05.7: an unprocessed sheet cannot go back", async () => {
      const user = await trialUser(5);
      const { sheet } = await oneSheet(user);
      expect(await giveBack(user, sheet.id)).toEqual({ ok: false, reason: "not_ready" });
    });

    it("US-05.7: once given back, the groups cannot be reviewed", async () => {
      const user = await trialUser(5);
      const { sheet } = await processed(user);
      const [first] = await ws().listSheetGroups({ userId: user, sheetId: sheet.id });
      await giveBack(user, sheet.id);
      expect(
        await review().setGroupState({
          userId: user,
          sheetId: sheet.id,
          groupId: first?.id ?? "",
          state: "confirmed",
          now: minutes(11),
        }),
      ).toEqual({ ok: false, reason: "not_reviewable" });
    });

    it("US-05.7: processing a returned sheet again charges it again and clears the mark", async () => {
      const user = await trialUser(5);
      const { sheet } = await processed(user);
      await giveBack(user, sheet.id);
      expect(await available(user)).toBe(5);

      const submitted = await queue().submit({
        userId: user,
        sheetId: sheet.id,
        now: minutes(20),
      });
      expect(submitted).toMatchObject({ ok: true, charged: true });
      expect(await available(user)).toBe(4);
      await claimAndFinish(sheet.id, "ready", minutes(21), { groups: [group()] });
      expect(await ws().getSheet({ userId: user, sheetId: sheet.id })).toMatchObject({
        status: "ready",
        creditReturned: false,
        groupCount: 1,
        confirmedCount: 0,
      });
    });
  });
}
