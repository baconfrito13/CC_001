import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { SampleProjectInput } from "@/lib/data/types";
import type { Harness } from "./harness";
import { days, minutes, T0 } from "./ledger.contract";
import { group, inOwnHarness, lineGroup } from "./processing.contract";

/**
 * The account contract (slice S-08): the sample project of US-11 and erasing an account for
 * US-15. The same scenarios run against the in-memory store and the SQL functions of the
 * migration (and, in `npm run test:pg`, a real Postgres), so test mode cannot drift.
 */
export function defineAccountContract(label: string, create: () => Promise<Harness>) {
  const title = (part: string) => `account contract (${part}): ${label}`;

  /** What the app hands the store for a new sample project: ids of its own, eight groups. */
  const sampleInput = (userId: string, now = T0): SampleProjectInput => {
    const projectId = randomUUID();
    const documentId = randomUUID();
    const sheetId = randomUUID();
    return {
      userId,
      projectId,
      documentId,
      sheetId,
      name: "Projeto de exemplo",
      fileName: "exemplo.pdf",
      storagePath: `${userId}/${projectId}/${documentId}.pdf`,
      geometryPath: `${userId}/${projectId}/${sheetId}.rgeo`,
      sizeBytes: 2_000,
      sheet: {
        widthPt: 1190.55,
        heightPt: 1683.78,
        scaleRatio: 100,
        elementCount: 23,
        styleCount: 8,
        dominantShare: 0.2609,
      },
      groups: [
        group({ elementCount: 3, areaM2: 162.5, perimeterM: 145 }),
        group({ styleKey: "#aa0000|-|0.35|@0", stroke: "#aa0000", elementCount: 2 }),
        group({ styleKey: "#00aa00|-|0.35|@0", stroke: "#00aa00", elementCount: 2 }),
        group({ styleKey: "#aaaa00|-|0.35|@0", stroke: "#aaaa00", elementCount: 1 }),
        group({ styleKey: "#00aaaa|-|0.35|@0", stroke: "#00aaaa", elementCount: 1 }),
        lineGroup({ elementCount: 6, lengthM: 141 }),
        lineGroup({
          styleKey: "#aa00aa|-|0.35|@3,2",
          stroke: "#aa00aa",
          elementCount: 4,
        }),
        lineGroup({
          styleKey: "#00aa00|-|0.25|@6,2",
          stroke: "#00aa00",
          elementCount: 2,
        }),
      ],
      now,
    };
  };

  inOwnHarness(title("sample project"), create, (w) => {
    const { h, ws, ledger, trialUser } = w;

    const open = async (userId: string, now = T0) => {
      const input = sampleInput(userId, now);
      const result = await h().store.account.createSampleProject(input);
      return { input, result };
    };

    it("US-11.1: creates a project with one processed sheet and its eight groups, ready to review", async () => {
      const user = await trialUser(5);
      const { input, result } = await open(user);
      expect(result).toEqual({
        ok: true,
        created: true,
        projectId: input.projectId,
        documentId: input.documentId,
        sheetId: input.sheetId,
      });

      const projects = await ws().listProjects({ userId: user });
      expect(projects).toHaveLength(1);
      expect(projects[0]).toMatchObject({
        id: input.projectId,
        name: "Projeto de exemplo",
        documentCount: 1,
        sheetCount: 1,
      });
      const sheet = await ws().getSheet({ userId: user, sheetId: input.sheetId });
      expect(sheet).toMatchObject({
        status: "ready",
        pageNo: 1,
        scaleRatio: 100,
        scaleSource: "detected",
        elementCount: 23,
        groupCount: 8,
        confirmedCount: 0,
        needsRecalc: false,
        creditReturned: false,
      });
      const groups = await ws().listSheetGroups({ userId: user, sheetId: input.sheetId });
      expect(groups).toHaveLength(8);
      expect(groups.every((g) => g.reviewState === "pending")).toBe(true);
      const documents = await ws().listDocuments({
        userId: user,
        projectId: input.projectId,
      });
      expect(documents[0]).toMatchObject({
        status: "ready",
        pageCount: 1,
        storagePath: input.storagePath,
      });
    });

    it("US-11.1: costs no quota: the balance is the same before and after", async () => {
      const user = await trialUser(5);
      const before = await ledger().balance({ userId: user, now: T0 });
      await open(user);
      const after = await ledger().balance({ userId: user, now: T0 });
      expect(after.available).toBe(before.available);
      expect(after.available).toBe(5);
      expect(after.lots).toEqual(before.lots);
    });

    it("US-11.1: works for an account with no sheets at all", async () => {
      const user = await h().newUser();
      const { result } = await open(user);
      expect(result).toMatchObject({ ok: true, created: true });
      expect((await ledger().balance({ userId: user, now: T0 })).available).toBe(0);
    });

    it("US-05.4: the trust answer on the sample is recorded as a sample and never activates", async () => {
      const user = await trialUser(5);
      const { input } = await open(user);
      const groups = await ws().listSheetGroups({
        userId: user,
        sheetId: input.sheetId,
      });
      for (const g of groups.slice(0, 3)) {
        await h().store.review.setGroupState({
          userId: user,
          sheetId: input.sheetId,
          groupId: g.id,
          state: "confirmed",
          now: minutes(1),
        });
      }
      const answer = await h().store.review.answerTrust({
        userId: user,
        sheetId: input.sheetId,
        answer: "yes",
        now: minutes(2),
      });
      expect(answer).toMatchObject({ ok: true, sample: true, activated: false });
      expect(await h().activatedAt(user)).toBeNull();
    });

    it("US-11: asking again while the sample exists returns it and makes nothing", async () => {
      const user = await trialUser(5);
      const first = await open(user);
      const second = await open(user, minutes(5));
      expect(second.result).toEqual({
        ok: true,
        created: false,
        projectId: first.input.projectId,
        documentId: first.input.documentId,
        sheetId: first.input.sheetId,
      });
      expect(await ws().listProjects({ userId: user })).toHaveLength(1);
      const stray = await ws().getProject({
        userId: user,
        projectId: second.input.projectId,
      });
      expect(stray).toBeNull();
    });

    it("US-11.2: deleting the sample removes only that copy, and it can be opened again", async () => {
      const user = await trialUser(5);
      const other = await trialUser(5);
      const mine = await open(user);
      const theirs = await open(other);
      expect(theirs.result).toMatchObject({ ok: true, created: true });
      if (!mine.result.ok || !theirs.result.ok) throw new Error("not opened");
      expect(theirs.result.projectId).not.toBe(mine.result.projectId);

      expect(
        await ws().deleteProject({ userId: user, projectId: mine.input.projectId }),
      ).toBe(true);
      expect(await ws().listProjects({ userId: user })).toHaveLength(0);
      // The other account's copy is untouched.
      expect(await ws().listProjects({ userId: other })).toHaveLength(1);
      expect(
        (await ws().listSheetGroups({ userId: other, sheetId: theirs.input.sheetId }))
          .length,
      ).toBe(8);

      const again = await open(user, minutes(10));
      expect(again.result).toMatchObject({ ok: true, created: true });
      expect(await ws().listProjects({ userId: user })).toHaveLength(1);
    });

    it("US-02.6: another account cannot read the sample of this one", async () => {
      const user = await trialUser(5);
      const intruder = await trialUser(5);
      const { input } = await open(user);
      expect(
        await ws().getProject({ userId: intruder, projectId: input.projectId }),
      ).toBeNull();
      expect(
        await ws().getSheet({ userId: intruder, sheetId: input.sheetId }),
      ).toBeNull();
      expect(
        await ws().listSheetGroups({ userId: intruder, sheetId: input.sheetId }),
      ).toEqual([]);
    });

    it("US-11: an account that does not exist has no sample", async () => {
      const result = await h().store.account.createSampleProject(
        sampleInput(randomUUID()),
      );
      expect(result).toEqual({ ok: false, reason: "not_found" });
    });

    it("US-11: two clicks at once make one project and both answers name it", async () => {
      const user = await trialUser(5);
      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          h().store.account.createSampleProject(sampleInput(user)),
        ),
      );
      const created = results.filter((r) => r.ok && r.created);
      expect(created).toHaveLength(1);
      const ids = new Set(results.map((r) => (r.ok ? r.projectId : "")));
      expect(ids.size).toBe(1);
      expect(await ws().listProjects({ userId: user })).toHaveLength(1);
    });

    it("US-11: a sample can be put in the quantity map like any other project's groups", async () => {
      const user = await trialUser(5);
      const { input } = await open(user);
      const map = await h().store.map.getMap({
        userId: user,
        projectId: input.projectId,
      });
      expect(map?.groups).toHaveLength(8);
      expect(map?.groups.every((g) => g.articleId === null)).toBe(true);
    });
  });

  inOwnHarness(title("erasing an account"), create, (w) => {
    const { h, ws, ledger, trialUser, oneSheet } = w;

    const billing = () => h().store.billing;

    /** An account with a processed project, a map, a Pass, a subscription and a customer. */
    const richAccount = async (stripeRef: string, customer: string) => {
      const user = await trialUser(5);
      const { project, sheet } = await oneSheet(user);
      // A pass bought and a subscription, both through the billing contract.
      const purchase = await billing().recordPurchase({
        userId: user,
        kind: "pass",
        passSize: 20,
        sheets: 20,
        amountMinor: 5900,
        taxMinor: 0,
        currency: "EUR",
        stripeRef,
        paymentRef: null,
        now: T0,
      });
      await ledger().grantLot({
        userId: user,
        origin: "pass",
        sheets: 20,
        expiresAt: days(90),
        purchaseId: purchase.purchaseId,
        now: T0,
      });
      await billing().linkCustomer({ userId: user, customerId: customer });
      await billing().upsertSubscription({
        userId: user,
        subscriptionId: `sub_${stripeRef}`,
        plan: "empresa",
        founderPrice: false,
        currentPeriodEnd: days(30),
        cancelAtPeriodEnd: false,
        eventAt: T0,
        now: T0,
      });
      const chapter = await h().store.map.createNode({
        userId: user,
        projectId: project.id,
        kind: "chapter",
        parentId: null,
        code: "1",
        title: "Pavimentos",
        unit: null,
        thicknessM: null,
        now: T0,
      });
      return { user, project, sheet, purchase, chapter };
    };

    it("US-15.2: removes the projects, sheets, map, lots and subscription of the account", async () => {
      const ref = `pi_${randomUUID()}`;
      const { user, project, sheet } = await richAccount(ref, `cus_${randomUUID()}`);
      expect((await ledger().balance({ userId: user, now: T0 })).available).toBe(25);

      const result = await h().store.account.deleteAccount({
        userId: user,
        auditRef: "ref-1",
        now: minutes(5),
      });
      expect(result).toEqual({ ok: true });

      expect(await ws().listProjects({ userId: user })).toEqual([]);
      expect(await ws().getProject({ userId: user, projectId: project.id })).toBeNull();
      expect(await ws().getSheet({ userId: user, sheetId: sheet.id })).toBeNull();
      expect(
        await h().store.map.getMap({ userId: user, projectId: project.id }),
      ).toBeNull();
      expect((await ledger().balance({ userId: user, now: minutes(5) })).available).toBe(
        0,
      );
      const overview = await billing().overview({ userId: user });
      expect(overview.subscription).toBeNull();
      expect(overview.purchases).toEqual([]);
      expect(overview.hasCustomer).toBe(false);
      expect(await billing().contact({ userId: user })).toBeNull();
    });

    it("US-15.2: leaves every other account exactly as it was", async () => {
      const mine = await richAccount(`pi_${randomUUID()}`, `cus_${randomUUID()}`);
      const theirs = await richAccount(`pi_${randomUUID()}`, `cus_${randomUUID()}`);
      await h().store.account.deleteAccount({
        userId: mine.user,
        auditRef: "ref-2",
        now: minutes(5),
      });
      expect(await ws().listProjects({ userId: theirs.user })).toHaveLength(1);
      expect(
        (await ledger().balance({ userId: theirs.user, now: minutes(5) })).available,
      ).toBe(25);
      const overview = await billing().overview({ userId: theirs.user });
      expect(overview.subscription?.plan).toBe("empresa");
      expect(overview.purchases).toHaveLength(1);
      expect(
        await h().store.map.getMap({ userId: theirs.user, projectId: theirs.project.id }),
      ).not.toBeNull();
    });

    it("US-15.2: the purchase stays for the fiscal retention but loses its owner", async () => {
      const ref = `pi_${randomUUID()}`;
      const { user, purchase } = await richAccount(ref, `cus_${randomUUID()}`);
      await h().store.account.deleteAccount({
        userId: user,
        auditRef: "ref-3",
        now: minutes(5),
      });
      // Recording the same Stripe payment again finds the purchase that is still there.
      const again = await billing().recordPurchase({
        userId: await h().newUser(),
        kind: "pass",
        passSize: 20,
        sheets: 20,
        amountMinor: 5900,
        taxMinor: 0,
        currency: "EUR",
        stripeRef: ref,
        paymentRef: null,
        now: minutes(6),
      });
      expect(again).toEqual({ purchaseId: purchase.purchaseId, created: false });
    });

    it("US-15.2: remembers the Stripe customer, without the person, for the events still to come", async () => {
      const customer = `cus_${randomUUID()}`;
      const stranger = `cus_${randomUUID()}`;
      const { user } = await richAccount(`pi_${randomUUID()}`, customer);
      expect(await billing().customerDeleted({ customerId: customer })).toBe(false);

      await h().store.account.deleteAccount({
        userId: user,
        auditRef: "ref-4",
        now: minutes(5),
      });
      expect(await billing().customerDeleted({ customerId: customer })).toBe(true);
      expect(await billing().userOfCustomer({ customerId: customer })).toBeNull();
      expect(await billing().customerDeleted({ customerId: stranger })).toBe(false);
    });

    it("US-08.6: the trial of an erased email cannot be claimed again", async () => {
      const email = `${randomUUID()}@empresa-exemplo.pt`;
      const first = await h().newUser({ email });
      const granted = await ledger().grantTrial({
        userId: first,
        email,
        sheets: 5,
        days: 14,
        now: T0,
      });
      expect(granted.granted).toBe(true);
      await h().store.account.deleteAccount({
        userId: first,
        auditRef: "ref-5",
        now: minutes(5),
      });
      const second = await h().newUser();
      const again = await ledger().grantTrial({
        userId: second,
        email,
        sheets: 5,
        days: 14,
        now: minutes(10),
      });
      expect(again).toEqual({ granted: false, reason: "already_used" });
    });

    it("US-15.2: an account that does not exist, or was already erased, answers not found", async () => {
      expect(
        await h().store.account.deleteAccount({
          userId: randomUUID(),
          auditRef: "ref-6",
          now: T0,
        }),
      ).toEqual({ ok: false, reason: "not_found" });
      const user = await h().newUser();
      expect(
        await h().store.account.deleteAccount({
          userId: user,
          auditRef: "ref-7",
          now: T0,
        }),
      ).toEqual({ ok: true });
      expect(
        await h().store.account.deleteAccount({
          userId: user,
          auditRef: "ref-7",
          now: T0,
        }),
      ).toEqual({ ok: false, reason: "not_found" });
    });

    it("US-15.2: an erased account's sample project goes too, and a new account can open its own", async () => {
      const user = await trialUser(5);
      const input = sampleInput(user);
      await h().store.account.createSampleProject(input);
      await h().store.account.deleteAccount({ userId: user, auditRef: "ref-8", now: T0 });
      expect(
        await ws().getProject({ userId: user, projectId: input.projectId }),
      ).toBeNull();
      const other = await trialUser(5);
      const opened = await h().store.account.createSampleProject(sampleInput(other));
      expect(opened).toMatchObject({ ok: true, created: true });
    });
  });
}
