import { describe, expect, it } from "vitest";
import { createLogger } from "@/lib/core/logger";
import { MemoryDataStore } from "@/lib/data/memory";
import { ConsoleEmailSender } from "@/lib/email/console";
import { ALERT_THRESHOLDS, alertEmail, evaluateAlerts } from "@/lib/ops/alerts";
import { ALERT_REPEAT_SECONDS, createOpsService } from "@/lib/ops/service";

const calm = { finished: 100, failed: 0, sweptThisRun: 0, oldestQueuedSeconds: null };

describe("the alert rules (docs/04-architecture.md section 12)", () => {
  it("ops: a calm system raises nothing", () => {
    expect(evaluateAlerts(calm)).toEqual([]);
    expect(evaluateAlerts({ ...calm, oldestQueuedSeconds: 30 })).toEqual([]);
  });

  it("ops: more than 3 % of the finished sheets failing raises failure_rate, 3 % exactly does not", () => {
    expect(evaluateAlerts({ ...calm, finished: 100, failed: 3 })).toEqual([]);
    expect(evaluateAlerts({ ...calm, finished: 100, failed: 4 })).toEqual([
      { kind: "failure_rate", figures: { failed: 4, finished: 100, percent: 4 } },
    ]);
  });

  it("ops: with fewer than 20 finished sheets the share says nothing", () => {
    expect(ALERT_THRESHOLDS.minFinished).toBe(20);
    expect(evaluateAlerts({ ...calm, finished: 19, failed: 19 })).toEqual([]);
    expect(evaluateAlerts({ ...calm, finished: 20, failed: 20 })).toHaveLength(1);
  });

  it("ops: sheets that were stuck in processing raise stuck_sheets", () => {
    expect(evaluateAlerts({ ...calm, sweptThisRun: 2 })).toEqual([
      { kind: "stuck_sheets", figures: { swept: 2 } },
    ]);
  });

  it("ops: a sheet waiting more than 10 minutes raises queue_stalled, 10 minutes exactly does not", () => {
    expect(evaluateAlerts({ ...calm, oldestQueuedSeconds: 600 })).toEqual([]);
    expect(evaluateAlerts({ ...calm, oldestQueuedSeconds: 601 })).toEqual([
      { kind: "queue_stalled", figures: { waitingMinutes: 10 } },
    ]);
  });

  it("several problems at once raise several alerts", () => {
    const kinds = evaluateAlerts({
      finished: 50,
      failed: 10,
      sweptThisRun: 1,
      oldestQueuedSeconds: 900,
    }).map((alert) => alert.kind);
    expect(kinds).toEqual(["failure_rate", "stuck_sheets", "queue_stalled"]);
  });

  it("the emails carry figures only, in pt-PT, and point at the runbook", () => {
    for (const alert of evaluateAlerts({
      finished: 50,
      failed: 10,
      sweptThisRun: 1,
      oldestQueuedSeconds: 900,
    })) {
      const mail = alertEmail(alert);
      expect(mail.subject).toMatch(/^\[Rastoplan\] Alerta:/);
      expect(mail.text).toContain("docs/runbooks");
      expect(mail.text).not.toMatch(/@|\.pdf|[0-9a-f]{8}-[0-9a-f]{4}/);
    }
    expect(
      alertEmail({
        kind: "failure_rate",
        figures: { failed: 4, finished: 100, percent: 4 },
      }).text,
    ).toContain("4 de 100 folhas falharam nas últimas 24 horas (4 %");
  });
});

describe("the operator's service", () => {
  const T0 = new Date("2026-12-01T10:00:00.000Z");

  function world() {
    let clock = T0;
    const store = new MemoryDataStore();
    const email = new ConsoleEmailSender(() => {});
    const lines: string[] = [];
    const service = createOpsService({
      store,
      email,
      log: createLogger((_level, line) => lines.push(line)),
      now: () => clock,
      to: "apoio@rastoplan.test",
    });
    return {
      store,
      email,
      lines,
      service,
      advance: (ms: number) => {
        clock = new Date(clock.getTime() + ms);
      },
    };
  }

  /** `n` sheets that finished (`failed` of them failing), claimed just now. */
  async function finishedSheets(w: ReturnType<typeof world>, n: number, failed: number) {
    const user = "11111111-1111-4111-8111-111111111111";
    w.store.addUser(user, { email: "ops@empresa.pt" });
    await w.store.ledger.grantTrial({
      userId: user,
      email: "ops@empresa.pt",
      sheets: n,
      days: 14,
      now: T0,
    });
    const project = await w.store.workspace.createProject({
      userId: user,
      name: "P",
      now: T0,
    });
    const documentId = crypto.randomUUID();
    await w.store.workspace.registerDocument({
      userId: user,
      projectId: project.id,
      documentId,
      storagePath: `${user}/${project.id}/${documentId}.pdf`,
      fileName: "p.pdf",
      sizeBytes: 100,
      now: T0,
    });
    const done = await w.store.workspace.finalizeDocument({
      userId: user,
      documentId,
      pageCount: n,
      sheets: Array.from({ length: n }, (_, i) => ({
        pageNo: i + 1,
        widthPt: 100,
        heightPt: 100,
        scaleRatio: 100,
        scaleSource: "detected" as const,
      })),
      now: T0,
    });
    if (!done.ok) throw new Error("not finalized");
    for (const [index, sheet] of done.document.sheets.entries()) {
      await w.store.processing.submit({ userId: user, sheetId: sheet.id, now: T0 });
      const claimed = await w.store.processing.claimNext({ now: T0, perUser: 100 });
      if (!claimed) throw new Error("nothing claimed");
      await w.store.processing.finish({
        sheetId: claimed.sheetId,
        outcome: index < failed ? "failed" : "ready",
        scaleRatio: 100,
        now: T0,
        result: index < failed ? { failureReason: "internal" } : { groups: [] },
      });
    }
  }

  it("ops: emails the founder once when more than 3 % of the sheets fail, and again only after six hours", async () => {
    const w = world();
    await finishedSheets(w, 25, 5);
    expect(await w.service.checkAlerts({ sweptThisRun: 0 })).toEqual(["failure_rate"]);
    expect(w.email.outbox).toHaveLength(1);
    expect(w.email.outbox[0]).toMatchObject({ to: "apoio@rastoplan.test" });
    expect(w.email.outbox[0]?.subject).toContain("muitas folhas a falhar");

    // The same problem a minute later is the same email: nothing new.
    w.advance(60_000);
    expect(await w.service.checkAlerts({ sweptThisRun: 0 })).toEqual([]);
    expect(w.email.outbox).toHaveLength(1);

    w.advance(ALERT_REPEAT_SECONDS * 1000);
    expect(await w.service.checkAlerts({ sweptThisRun: 0 })).toEqual(["failure_rate"]);
    expect(w.email.outbox).toHaveLength(2);
  });

  it("ops: sheets the run had to fail raise stuck_sheets; a calm run raises nothing", async () => {
    const w = world();
    expect(await w.service.checkAlerts({ sweptThisRun: 0 })).toEqual([]);
    expect(w.email.outbox).toHaveLength(0);
    expect(await w.service.checkAlerts({ sweptThisRun: 3 })).toEqual(["stuck_sheets"]);
    expect(w.email.outbox[0]?.text).toContain("3 folha(s)");
  });

  it("ops: an alert is also an error line, so the error tracker sees its kind", async () => {
    const w = world();
    await w.service.checkAlerts({ sweptThisRun: 1 });
    const line = JSON.parse(w.lines.find((l) => l.includes("ops_alert")) ?? "{}");
    expect(line).toMatchObject({
      level: "error",
      msg: "ops_alert",
      check: "stuck_sheets",
    });
  });

  it("an email that cannot be sent is logged and does not throw", async () => {
    const w = world();
    w.email.send = async () => {
      throw new Error("mail down");
    };
    await expect(w.service.checkAlerts({ sweptThisRun: 1 })).resolves.toEqual([]);
    expect(w.lines.some((l) => l.includes("ops_alert_email_failed"))).toBe(true);
  });

  it("ops: counters are tidied once an hour at most", async () => {
    const w = world();
    expect(await w.service.purgeCounters()).toBe(0);
    await w.store.security.rateLimitHit({
      key: "old",
      limit: 5,
      windowSeconds: 3600,
      now: new Date(T0.getTime() - 30 * 3_600_000),
    });
    // The hour's turn was already taken: the old window waits for the next one.
    expect(await w.service.purgeCounters()).toBe(0);
    w.advance(3_601_000);
    expect(await w.service.purgeCounters()).toBeGreaterThanOrEqual(1);
  });
});
