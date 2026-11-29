import { describe, expect, it } from "vitest";
import { decodeGeometryPackage, gunzipPackage } from "@/lib/engine";
import { accountWorld } from "../support/account-world";

describe("the sample project (US-11)", () => {
  it("US-11.1: opens a project with one processed sheet and 8 groups, free, in under 3 s", async () => {
    const world = accountWorld();
    const user = await world.newUser();
    const started = Date.now();
    const opened = await world.service.openSample({ userId: user.id, locale: "pt" });
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(opened).toMatchObject({ ok: true, created: true });
    if (!opened.ok) return;

    const project = await world.store.workspace.getProject({
      userId: user.id,
      projectId: opened.projectId,
    });
    expect(project?.name).toBe("Projeto de exemplo");
    const sheet = await world.store.workspace.getSheet({
      userId: user.id,
      sheetId: opened.sheetId,
    });
    expect(sheet).toMatchObject({ status: "ready", groupCount: 8, scaleRatio: 100 });
    // It costs nothing: the trial's five sheets are all still there.
    expect(
      (await world.store.ledger.balance({ userId: user.id, now: new Date() })).available,
    ).toBe(5);
    expect(world.events("sample_project_opened").map((e) => e.props)).toEqual([
      { created: true },
    ]);
  });

  it("US-11.1: the files stored are the sample PDF and a geometry package that decodes to 8 groups", async () => {
    const world = accountWorld();
    const user = await world.newUser();
    const opened = await world.service.openSample({ userId: user.id, locale: "en" });
    if (!opened.ok) throw new Error("not opened");
    const document = (
      await world.store.workspace.listDocuments({
        userId: user.id,
        projectId: opened.projectId,
      })
    )[0];
    const pdf = await world.storage.get({
      bucket: "uploads",
      path: document?.storagePath ?? "",
    });
    expect(new TextDecoder().decode((pdf ?? new Uint8Array()).slice(0, 5))).toBe("%PDF-");
    const geometryPath = `${user.id}/${opened.projectId}/${opened.sheetId}.rgeo`;
    const gz = await world.storage.get({ bucket: "geometry", path: geometryPath });
    if (!gz) throw new Error("no geometry package");
    const decoded = decodeGeometryPackage(await gunzipPackage(gz));
    expect(decoded.assignment.groups).toHaveLength(8);
    expect(decoded.sheet.elements.count).toBe(23);
    expect(world.storage.count("uploads")).toBe(1);
    expect(world.storage.count("geometry")).toBe(1);
  });

  it("US-11: asking again returns the same project and leaves no stray files", async () => {
    const world = accountWorld();
    const user = await world.newUser();
    const first = await world.service.openSample({ userId: user.id, locale: "pt" });
    const second = await world.service.openSample({ userId: user.id, locale: "pt" });
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second).toMatchObject({ created: false, projectId: first.projectId });
    expect(world.storage.count("uploads")).toBe(1);
    expect(world.storage.count("geometry")).toBe(1);
    expect((await world.store.workspace.listProjects({ userId: user.id })).length).toBe(
      1,
    );
  });

  it("US-11.2: deleting the copy and opening again makes a new one", async () => {
    const world = accountWorld();
    const user = await world.newUser();
    const first = await world.service.openSample({ userId: user.id, locale: "pt" });
    if (!first.ok) throw new Error("not opened");
    await world.store.workspace.deleteProject({
      userId: user.id,
      projectId: first.projectId,
    });
    const again = await world.service.openSample({ userId: user.id, locale: "pt" });
    expect(again).toMatchObject({ ok: true, created: true });
    if (again.ok) expect(again.projectId).not.toBe(first.projectId);
  });

  it("is limited per account and hour", async () => {
    const world = accountWorld({ limits: { samplesPerHour: 2 } });
    const user = await world.newUser();
    await world.service.openSample({ userId: user.id, locale: "pt" });
    await world.service.openSample({ userId: user.id, locale: "pt" });
    const third = await world.service.openSample({ userId: user.id, locale: "pt" });
    expect(third).toMatchObject({ ok: false, reason: "rate_limited" });
  });

  it("an account that does not exist gets no project and leaves no files behind", async () => {
    const world = accountWorld();
    const result = await world.service.openSample({
      userId: "11111111-1111-4111-8111-111111111111",
      locale: "pt",
    });
    expect(result).toEqual({ ok: false, reason: "not_found" });
    expect(world.storage.count("uploads")).toBe(0);
    expect(world.storage.count("geometry")).toBe(0);
  });

  it("a failure while creating the rows removes the files it had stored", async () => {
    const world = accountWorld();
    const user = await world.newUser();
    world.store.account.createSampleProject = async () => {
      throw new Error("database down");
    };
    await expect(
      world.service.openSample({ userId: user.id, locale: "pt" }),
    ).rejects.toThrow("database down");
    expect(world.storage.count("uploads")).toBe(0);
    expect(world.storage.count("geometry")).toBe(0);
  });
});

describe("exporting the data (US-15.1)", () => {
  it("US-15.1: gives projects, sheets, groups and a download link for each PDF, and says so as an event", async () => {
    const world = accountWorld();
    const user = await world.newUser();
    const opened = await world.service.openSample({ userId: user.id, locale: "pt" });
    if (!opened.ok) throw new Error("not opened");
    await world.store.workspace.createProject({
      userId: user.id,
      name: "Segundo projeto",
      now: new Date(),
    });

    const result = await world.service.exportData({
      userId: user.id,
      email: user.email,
      locale: "pt",
    });
    if (!result.ok) throw new Error("not exported");
    expect(result.data.projects).toHaveLength(2);
    const sample = result.data.projects.find((p) => p.id === opened.projectId);
    const sheet = sample?.documents[0]?.sheets[0];
    expect(sheet?.groups).toHaveLength(8);
    expect(sample?.documents[0]?.download?.url).toContain("/api/dev/storage/uploads/");
    expect(result.data.account.email).toBe(user.email);
    expect(result.data.sheetBalance.available).toBe(5);
    expect(result.fileName).toMatch(/^rastoplan-dados-2026-12-01\.json$/);
    expect(world.events("account_export_requested").map((e) => e.props)).toEqual([
      { projects: 2 },
    ]);
  });

  it("US-15.1: never mixes in another account's projects", async () => {
    const world = accountWorld();
    const mine = await world.newUser();
    const theirs = await world.newUser();
    await world.service.openSample({ userId: theirs.id, locale: "pt" });
    const result = await world.service.exportData({
      userId: mine.id,
      email: mine.email,
      locale: "pt",
    });
    if (!result.ok) throw new Error("not exported");
    expect(result.data.projects).toEqual([]);
  });

  it("lists every purchase, not just the 20 the account page shows", async () => {
    const world = accountWorld();
    const user = await world.newUser();
    for (let index = 0; index < 25; index += 1) {
      await world.store.billing.recordPurchase({
        userId: user.id,
        kind: "subscription",
        passSize: null,
        sheets: 50,
        amountMinor: 9900,
        taxMinor: 0,
        currency: "EUR",
        stripeRef: `in_${index}`,
        paymentRef: null,
        now: new Date(Date.UTC(2026, 0, 1 + index)),
      });
    }
    const result = await world.service.exportData({
      userId: user.id,
      email: user.email,
      locale: "en",
    });
    if (!result.ok) throw new Error("not exported");
    expect(result.data.purchases).toHaveLength(25);
    expect(result.fileName).toMatch(/^rastoplan-data-/);
  });

  it("is limited per account and hour", async () => {
    const world = accountWorld({ limits: { exportsPerHour: 1 } });
    const user = await world.newUser();
    const args = { userId: user.id, email: user.email, locale: "pt" as const };
    expect((await world.service.exportData(args)).ok).toBe(true);
    expect(await world.service.exportData(args)).toMatchObject({
      ok: false,
      reason: "rate_limited",
    });
  });
});

describe("erasing the account (US-15.2)", () => {
  async function accountWithSubscription(world: ReturnType<typeof accountWorld>) {
    const user = await world.newUser("ana@empresa-exemplo.pt");
    await world.service.openSample({ userId: user.id, locale: "pt" });
    await world.store.billing.upsertSubscription({
      userId: user.id,
      subscriptionId: "sub_ana",
      plan: "empresa",
      founderPrice: false,
      currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
      cancelAtPeriodEnd: false,
      eventAt: new Date("2026-12-01T00:00:00Z"),
      now: new Date("2026-12-01T00:00:00Z"),
    });
    return user;
  }

  const erase = (
    world: ReturnType<typeof accountWorld>,
    user: { id: string; email: string },
    confirmEmail = user.email,
  ) =>
    world.service.deleteAccount({
      userId: user.id,
      email: user.email,
      locale: "pt",
      confirmEmail,
    });

  it("US-15.2: cancels the subscription, removes data and files and emails the confirmation", async () => {
    const world = accountWorld();
    const user = await accountWithSubscription(world);
    const other = await world.newUser();
    await world.service.openSample({ userId: other.id, locale: "pt" });
    expect(world.storage.count("uploads")).toBe(2);

    expect(await erase(world, user)).toEqual({ ok: true });

    expect(world.cancelled).toEqual(["sub_ana"]);
    expect(await world.store.workspace.listProjects({ userId: user.id })).toEqual([]);
    expect(world.storage.count("uploads")).toBe(1);
    expect(world.storage.count("geometry")).toBe(1);
    expect(await world.store.billing.contact({ userId: user.id })).toBeNull();
    // The other account is untouched.
    expect((await world.store.workspace.listProjects({ userId: other.id })).length).toBe(
      1,
    );

    const sent = world.email.lastTo(user.email);
    expect(sent?.subject).toBe("A sua conta Rastoplan foi apagada");
    expect(sent?.text).not.toContain("Projeto de exemplo");
    expect(world.events("account_deleted").map((e) => e.props)).toEqual([
      { had_subscription: true },
    ]);
  });

  it("US-15.2: the email of the account is typed to confirm, upper or lower case", async () => {
    const world = accountWorld();
    const user = await world.newUser("Ana@Empresa-Exemplo.pt");
    expect(await erase(world, user, "outra@pessoa.pt")).toEqual({
      ok: false,
      reason: "email_mismatch",
    });
    expect(await world.store.billing.contact({ userId: user.id })).not.toBeNull();
    expect(world.email.outbox).toHaveLength(0);
    expect(await erase(world, user, "  ana@empresa-exemplo.PT ")).toEqual({ ok: true });
  });

  it("US-15.2: a provider that cannot cancel stops everything, and a retry finishes the job", async () => {
    const world = accountWorld({ failCancel: true });
    const user = await accountWithSubscription(world);
    expect(await erase(world, user)).toEqual({
      ok: false,
      reason: "provider_unavailable",
    });
    expect((await world.store.workspace.listProjects({ userId: user.id })).length).toBe(
      1,
    );
    expect(world.storage.count("uploads")).toBe(1);
    expect(world.events("account_deleted")).toHaveLength(0);

    world.state.failCancel = false;
    expect(await erase(world, user)).toEqual({ ok: true });
    expect(world.cancelled).toEqual(["sub_ana"]);
  });

  it("US-15.2: an account without a subscription, or with one already cancelled, calls no provider", async () => {
    const world = accountWorld();
    const plain = await world.newUser();
    expect(await erase(world, plain)).toEqual({ ok: true });
    const lapsed = await world.newUser();
    await world.store.billing.upsertSubscription({
      userId: lapsed.id,
      subscriptionId: "sub_old",
      plan: "independente",
      founderPrice: false,
      currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
      cancelAtPeriodEnd: false,
      eventAt: new Date("2026-12-01T00:00:00Z"),
      now: new Date("2026-12-01T00:00:00Z"),
    });
    await world.store.billing.cancelSubscription({
      userId: lapsed.id,
      subscriptionId: "sub_old",
      now: new Date("2026-12-02T00:00:00Z"),
    });
    expect(await erase(world, lapsed)).toEqual({ ok: true });
    expect(world.cancelled).toEqual([]);
    expect(world.events("account_deleted").map((e) => e.props)).toEqual([
      { had_subscription: false },
      { had_subscription: false },
    ]);
  });

  it("US-08.12: an account with an open payment dispute cannot be erased", async () => {
    const world = accountWorld();
    const user = await world.newUser();
    world.store.setFrozen(user.id, true);
    expect(await erase(world, user)).toEqual({ ok: false, reason: "frozen" });
    expect(await world.store.billing.contact({ userId: user.id })).not.toBeNull();
  });

  it("a confirmation email that cannot be sent does not undo the erasure", async () => {
    const world = accountWorld({ failEmail: true });
    const user = await world.newUser();
    expect(await erase(world, user)).toEqual({ ok: true });
    expect(await world.store.billing.contact({ userId: user.id })).toBeNull();
  });

  it("the audit line names nobody: only a keyed hash of the id", async () => {
    const world = accountWorld();
    const user = await world.newUser("ana@empresa-exemplo.pt");
    await erase(world, user);
    const line = world.store.account.audit[0];
    expect(line?.action).toBe("account_deleted");
    expect(line?.target).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(world.store.account.audit)).not.toContain(user.id);
    expect(JSON.stringify(world.store.account.audit)).not.toContain("ana@");
  });

  it("is limited per account and hour, and a wrong email counts", async () => {
    const world = accountWorld({ limits: { deletesPerHour: 2 } });
    const user = await world.newUser();
    await erase(world, user, "x@y.pt");
    await erase(world, user, "x@y.pt");
    expect(await erase(world, user)).toMatchObject({ ok: false, reason: "rate_limited" });
  });
});
