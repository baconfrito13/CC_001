import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { eraseByOperator } from "@/lib/ops/erase";
import { planReconciliation, replayMissing } from "@/lib/ops/reconcile";
import { accountWorld } from "../support/account-world";

describe("erasing an account by hand (runbook)", () => {
  async function accountToErase() {
    const world = accountWorld();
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
    return { world, user };
  }

  it("US-15.2: erases the account the request names, with the same steps as the button", async () => {
    const { world, user } = await accountToErase();
    const result = await eraseByOperator(
      { store: world.store, service: world.service },
      { userId: user.id, email: " ANA@empresa-exemplo.pt ", dryRun: false },
    );
    expect(result.status).toBe("erased");
    expect(result.message).not.toContain("ana@");
    expect(result.message).not.toContain(user.id);
    expect(world.cancelled).toEqual(["sub_ana"]);
    expect(world.storage.count("uploads")).toBe(0);
    expect(await world.store.billing.contact({ userId: user.id })).toBeNull();
    expect(world.email.lastTo("ana@empresa-exemplo.pt")?.subject).toContain(
      "foi apagada",
    );
  });

  it("a dry run says what would go and changes nothing", async () => {
    const { world, user } = await accountToErase();
    const result = await eraseByOperator(
      { store: world.store, service: world.service },
      { userId: user.id, email: "ana@empresa-exemplo.pt", dryRun: true },
    );
    expect(result.status).toBe("dry_run");
    expect(result.message).toContain("1 projeto(s) e 1 folha(s)");
    expect(result.message).toContain("subscrição ativa");
    expect(world.cancelled).toEqual([]);
    expect(world.storage.count("uploads")).toBe(1);
    expect(await world.store.billing.contact({ userId: user.id })).not.toBeNull();
  });

  it("refuses when the email of the request is not the account's, or the account does not exist", async () => {
    const { world, user } = await accountToErase();
    const deps = { store: world.store, service: world.service };
    expect(
      (
        await eraseByOperator(deps, {
          userId: user.id,
          email: "outra@pessoa.pt",
          dryRun: false,
        })
      ).status,
    ).toBe("email_mismatch");
    expect(
      (
        await eraseByOperator(deps, {
          userId: "11111111-1111-4111-8111-111111111111",
          email: "ana@empresa-exemplo.pt",
          dryRun: false,
        })
      ).status,
    ).toBe("not_found");
    expect(world.storage.count("uploads")).toBe(1);
  });

  it("a payment dispute blocks it and says what to do", async () => {
    const { world, user } = await accountToErase();
    world.store.setFrozen(user.id, true);
    const result = await eraseByOperator(
      { store: world.store, service: world.service },
      { userId: user.id, email: "ana@empresa-exemplo.pt", dryRun: false },
    );
    expect(result.status).toBe("frozen");
    expect(result.message).toContain("Disputa de pagamento");
  });

  it("a provider that cannot cancel leaves everything in place and says to repeat", async () => {
    const { world, user } = await accountToErase();
    world.state.failCancel = true;
    const result = await eraseByOperator(
      { store: world.store, service: world.service },
      { userId: user.id, email: "ana@empresa-exemplo.pt", dryRun: false },
    );
    expect(result.status).toBe("provider_unavailable");
    expect(world.storage.count("uploads")).toBe(1);
  });
});

describe("reconciling with Stripe (runbook)", () => {
  const events = [
    { id: "evt_3", type: "invoice.paid", created: 300 },
    { id: "evt_1", type: "checkout.session.completed", created: 100 },
    { id: "evt_2", type: "customer.subscription.created", created: 200 },
    { id: "evt_x", type: "customer.created", created: 150 },
    { id: "evt_4", type: "charge.refunded", created: 400 },
  ];

  it("ops: lists the events we never handled, oldest first, and ignores types the app does not handle", () => {
    const plan = planReconciliation(events, new Set(["evt_2"]));
    expect(plan.considered).toBe(4);
    expect(plan.handled).toBe(1);
    expect(plan.missing.map((e) => e.id)).toEqual(["evt_1", "evt_3", "evt_4"]);
    expect(plan.missingByType).toEqual({
      "checkout.session.completed": 1,
      "invoice.paid": 1,
      "charge.refunded": 1,
    });
  });

  it("ops: when everything was handled there is nothing missing", () => {
    const plan = planReconciliation(events, new Set(events.map((e) => e.id)));
    expect(plan.missing).toEqual([]);
    expect(plan.handled).toBe(plan.considered);
  });

  it("ops: replays the missing events in order, counts the outcomes, and a failure does not stop the rest", async () => {
    const plan = planReconciliation(events, new Set());
    const order: string[] = [];
    const report = await replayMissing(
      plan,
      async (id) => {
        order.push(id);
        if (id === "evt_3")
          throw Object.assign(new Error("db down for ana@x.pt"), { code: "08006" });
        return id === "evt_2" ? "duplicate" : "handled";
      },
      (error) => (error as { code?: string }).code ?? "unknown",
    );
    expect(order).toEqual(["evt_1", "evt_2", "evt_3", "evt_4"]);
    expect(report.counts).toEqual({ handled: 2, duplicate: 1, ignored: 0, failed: 1 });
    expect(report.failures).toEqual([{ id: "evt_3", code: "08006" }]);
    expect(JSON.stringify(report)).not.toContain("ana@");
  });
});

describe("the scripts start (the way `npm run` starts them)", () => {
  const run = (script: string, args: string[]) =>
    spawnSync(
      process.execPath,
      [
        "--experimental-transform-types",
        "--disable-warning=ExperimentalWarning",
        "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
        "--import",
        "./scripts/register-ts-resolver.mjs",
        path.join("scripts", script),
        ...args,
      ],
      {
        cwd: path.resolve(import.meta.dirname, "../.."),
        encoding: "utf8",
        env: { ...process.env, DATA_ADAPTER: "", PAYMENTS_ADAPTER: "" },
        timeout: 60_000,
      },
    );

  it("erase-user without arguments prints its usage and stops with 2", () => {
    const result = run("erase-user.mts", []);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Uso: npm run erase-user");
  });

  it("erase-user against the test store refuses to run: it only makes sense on the real database", () => {
    const result = run("erase-user.mts", [
      "--user",
      "11111111-1111-4111-8111-111111111111",
      "--email",
      "a@b.pt",
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("DATA_ADAPTER=supabase");
  });

  it("reconcile-stripe refuses a window Stripe cannot serve, and refuses to run without Stripe", () => {
    expect(run("reconcile-stripe.mts", ["--dias", "45"]).status).toBe(2);
    const result = run("reconcile-stripe.mts", ["--dias", "7"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("PAYMENTS_ADAPTER=stripe");
  });
});
