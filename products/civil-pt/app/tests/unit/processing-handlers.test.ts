import { describe, expect, it } from "vitest";
import type { SessionUser } from "@/lib/auth/types";
import { createLogger } from "@/lib/core/logger";
import { handleMaintenance } from "@/lib/documents/maintenance";
import {
  handleProcessQueue,
  handleProcessSheet,
  handleProjectSheets,
  type ProcessingHandlerDeps,
} from "@/lib/processing/handlers";
import { vectorA2 } from "../../fixtures/sheets";
import { MINUTE } from "../support/documents-world";
import { type ProcessingWorld, processingWorld } from "../support/processing-world";

/** The operator's checks, silenced: these tests are about the other steps of the run. */
const quietOps = {
  checkAlerts: async () => [] as never[],
  purgeCounters: async () => 0,
};

const HOST = "rastoplan.test";
const ORIGIN = `https://${HOST}`;
const SECRET = "cron-secret-0123456789abcdef0123456789";

interface Scheduled {
  tasks: (() => Promise<unknown>)[];
}

function api(
  w: ProcessingWorld,
  userId: string | null,
  options: { mode?: "inline" | "after"; scheduled?: Scheduled } = {},
): Partial<ProcessingHandlerDeps> {
  const user: SessionUser | null = userId
    ? { id: userId, email: "x@y.pt", locale: "pt" }
    : null;
  return {
    processing: async () => ({
      service: w.processing,
      executor: w.executor,
      mode: options.mode ?? "after",
    }),
    user: async () => user,
    schedule: (task) => options.scheduled?.tasks.push(task),
    secret: () => SECRET,
    log: createLogger(() => {}),
  };
}

const call = (path: string, method: string, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: { host: HOST, origin: ORIGIN, ...headers },
  });

const problem = async (response: Response) => {
  expect(response.headers.get("content-type")).toBe("application/problem+json");
  return (await response.json()) as Record<string, unknown> & {
    status: number;
    code: string;
  };
};

async function setup() {
  const w = processingWorld();
  const user = await w.trialUser(5);
  const made = await w.sheetsFrom(user, vectorA2());
  const sheet = made.sheets[0];
  if (!sheet) throw new Error("a sheet was expected");
  return { w, user, projectId: made.projectId, sheetId: sheet.id };
}

describe("POST /api/sheets/:id/process", () => {
  it("US-04.5: answers 202 with the sheet 'queued' and starts the executor after the response", async () => {
    const { w, user, sheetId } = await setup();
    const scheduled: Scheduled = { tasks: [] };
    const response = await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, user, { scheduled }),
    );
    expect(response.status).toBe(202);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      sheet: expect.objectContaining({ id: sheetId, status: "queued" }),
      charged: true,
    });
    // Nothing ran yet: the work waits for the response to be sent.
    expect(await w.statusOf(user, sheetId)).toBe("queued");
    expect(scheduled.tasks).toHaveLength(1);

    await scheduled.tasks[0]?.();
    expect(await w.statusOf(user, sheetId)).toBe("ready");
    expect(await w.balanceOf(user)).toBe(4);
  });

  it("US-04.5: in inline mode the request waits for the sheet and answers 200 with it ready", async () => {
    const { w, user, sheetId } = await setup();
    const scheduled: Scheduled = { tasks: [] };
    const response = await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, user, { mode: "inline", scheduled }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      sheet: expect.objectContaining({
        id: sheetId,
        status: "ready",
        groupCount: 3,
        elementCount: 3,
      }),
      charged: true,
    });
    expect(scheduled.tasks).toHaveLength(0);
  });

  it("US-08.7: processing a ready sheet again is accepted, free, and says so", async () => {
    const { w, user, sheetId } = await setup();
    await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, user, { mode: "inline" }),
    );
    const again = await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, user, { mode: "inline" }),
    );
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ charged: false });
    expect(await w.balanceOf(user)).toBe(4);
  });

  it("T-06: three requests at once for one sheet with a balance of one charge it once and answer the same", async () => {
    const w = processingWorld();
    const user = await w.trialUser(1);
    const made = await w.sheetsFrom(user, vectorA2());
    const sheetId = made.sheets[0]?.id ?? "";
    const responses = await Promise.all(
      [1, 2, 3].map(() =>
        handleProcessSheet(
          call(`/api/sheets/${sheetId}/process`, "POST"),
          sheetId,
          api(w, user),
        ),
      ),
    );
    expect(responses.map((r) => r.status)).toEqual([202, 202, 202]);
    const bodies = (await Promise.all(responses.map((r) => r.json()))) as {
      charged: boolean;
    }[];
    expect(bodies.filter((b) => b.charged)).toHaveLength(1);
    expect(await w.balanceOf(user)).toBe(0);
  });

  it("US-08.5: 402 problem+json with the kind and the trial facts the page needs", async () => {
    const w = processingWorld();
    const user = await w.trialUser(1);
    const made = await w.sheetsFrom(user, vectorA2());
    const second = await w.sheetsFrom(user, vectorA2());
    await handleProcessSheet(call("/x", "POST"), made.sheets[0]?.id ?? "", api(w, user));
    const sheetId = second.sheets[0]?.id ?? "";
    const response = await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, user),
    );
    expect(response.status).toBe(402);
    expect(await problem(response)).toMatchObject({
      status: 402,
      code: "no_balance",
      kind: "trial",
      trial_used_up: true,
      trial_sheets: 5,
    });
    expect(w.events.named("quota_reached").map((e) => e.props)).toEqual([
      { kind: "trial" },
    ]);
    expect(await w.statusOf(user, sheetId)).toBe("uploaded");
  });

  it("US-03.2: 409 scale_required for a sheet without a scale", async () => {
    const w = processingWorld();
    const user = await w.trialUser(5);
    const made = await w.sheetsFrom(user, vectorA2(), { scale: null });
    const sheetId = made.sheets[0]?.id ?? "";
    const response = await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, user),
    );
    expect(response.status).toBe(409);
    expect((await problem(response)).code).toBe("scale_required");
    expect(await w.balanceOf(user)).toBe(5);
  });

  it("US-08.12: 403 account_frozen for a frozen account", async () => {
    const { w, user, sheetId } = await setup();
    w.store.setFrozen(user, true);
    const response = await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, user),
    );
    expect(response.status).toBe(403);
    expect((await problem(response)).code).toBe("account_frozen");
  });

  it("T-07: 429 with Retry-After once the hourly limit is used", async () => {
    const w = processingWorld({ requestsPerHour: 1 });
    const user = await w.trialUser(5);
    const made = await w.sheetsFrom(user, vectorA2());
    const sheetId = made.sheets[0]?.id ?? "";
    const once = () =>
      handleProcessSheet(
        call(`/api/sheets/${sheetId}/process`, "POST"),
        sheetId,
        api(w, user),
      );
    expect((await once()).status).toBe(202);
    const limited = await once();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await problem(limited)).code).toBe("rate_limited");
  });

  it("401 without a session and 403 from another origin, charging nothing", async () => {
    const { w, user, sheetId } = await setup();
    const anonymous = await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, null),
    );
    expect(anonymous.status).toBe(401);
    expect((await problem(anonymous)).code).toBe("unauthorized");

    const foreign = await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST", { origin: "https://evil.example" }),
      sheetId,
      api(w, user),
    );
    expect(foreign.status).toBe(403);
    expect(await w.balanceOf(user)).toBe(5);
    expect(await w.statusOf(user, sheetId)).toBe("uploaded");
  });

  it("US-02.6: another user's sheet and an id that is not a uuid are both 404", async () => {
    const { w, user, sheetId } = await setup();
    const stranger = await w.trialUser(5);
    const theirs = await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, stranger),
    );
    expect(theirs.status).toBe(404);
    const malformed = await handleProcessSheet(
      call("/api/sheets/zzz/process", "POST"),
      "zzz",
      api(w, user),
    );
    expect(malformed.status).toBe(404);
    expect(await w.balanceOf(user)).toBe(5);
    expect(await w.balanceOf(stranger)).toBe(5);
  });

  it("answers 500 without details when the store breaks", async () => {
    const { w, user, sheetId } = await setup();
    w.store.processing.submit = async () => {
      throw new Error("db password is hunter2");
    };
    const response = await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, user),
    );
    expect(response.status).toBe(500);
    expect(JSON.stringify(await problem(response))).not.toContain("hunter2");
  });
});

describe("GET /api/projects/:id/sheets", () => {
  it("US-04.5: returns the state of the user's sheets, as the page needs it", async () => {
    const { w, user, projectId, sheetId } = await setup();
    const before = await handleProjectSheets(
      call(`/api/projects/${projectId}/sheets`, "GET"),
      projectId,
      api(w, user),
    );
    expect(before.status).toBe(200);
    expect(before.headers.get("cache-control")).toBe("no-store");
    expect(await before.json()).toEqual({
      sheets: [
        expect.objectContaining({ id: sheetId, status: "uploaded", groupCount: 0 }),
      ],
    });

    await handleProcessSheet(
      call(`/api/sheets/${sheetId}/process`, "POST"),
      sheetId,
      api(w, user, { mode: "inline" }),
    );
    const after = await handleProjectSheets(
      call(`/api/projects/${projectId}/sheets`, "GET"),
      projectId,
      api(w, user),
    );
    expect(await after.json()).toEqual({
      sheets: [
        expect.objectContaining({
          id: sheetId,
          status: "ready",
          groupCount: 3,
          elementCount: 3,
        }),
      ],
    });
  });

  it("never shows a storage path or any other internal field of a sheet", async () => {
    const { w, user, projectId } = await setup();
    const response = await handleProjectSheets(
      call(`/api/projects/${projectId}/sheets`, "GET"),
      projectId,
      api(w, user),
    );
    const text = await response.text();
    expect(text).not.toContain("storage");
    expect(text).not.toContain(user);
    expect(Object.keys(JSON.parse(text).sheets[0]).sort()).toEqual([
      "confirmedCount",
      "creditReturned",
      "dominantShare",
      "elementCount",
      "groupCount",
      "heightPt",
      "id",
      "needsRecalc",
      "pageNo",
      "scaleRatio",
      "scaleSource",
      "status",
      "widthPt",
    ]);
  });

  it("401 without a session; 404 for another user's project and for a malformed id", async () => {
    const { w, user, projectId } = await setup();
    const stranger = await w.trialUser(5);
    expect(
      (
        await handleProjectSheets(
          call(`/api/projects/${projectId}/sheets`, "GET"),
          projectId,
          api(w, null),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await handleProjectSheets(
          call(`/api/projects/${projectId}/sheets`, "GET"),
          projectId,
          api(w, stranger),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await handleProjectSheets(
          call("/api/projects/x/sheets", "GET"),
          "x",
          api(w, user),
        )
      ).status,
    ).toBe(404);
  });
});

describe("POST /api/internal/process-queue (T-16)", () => {
  const run = (
    w: ProcessingWorld,
    authorization?: string,
    secret: string | null = SECRET,
  ) =>
    handleProcessQueue(
      call("/api/internal/process-queue", "POST", authorization ? { authorization } : {}),
      { ...api(w, null), secret: () => secret ?? undefined },
    );

  it("answers 401 without the secret, with a wrong one, and when none is configured", async () => {
    const { w, user, sheetId } = await setup();
    await w.processing.request({ userId: user, sheetId });
    expect((await run(w)).status).toBe(401);
    expect((await run(w, "Bearer wrong")).status).toBe(401);
    expect((await run(w, SECRET)).status).toBe(401);
    expect((await run(w, `Bearer ${SECRET}`, null)).status).toBe(401);
    // Nothing ran for any of them.
    expect(await w.statusOf(user, sheetId)).toBe("queued");
  });

  it("with the secret it runs the executor and says how many sheets it started", async () => {
    const { w, user, sheetId } = await setup();
    await w.processing.request({ userId: user, sheetId });
    const response = await run(w, `Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ processed: 1 });
    expect(await w.statusOf(user, sheetId)).toBe("ready");
  });
});

describe("GET /api/cron/maintenance and sheets (US-04 criterion 5)", () => {
  const maintain = (w: ProcessingWorld) =>
    handleMaintenance(
      new Request(`${ORIGIN}/api/cron/maintenance`, {
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      {
        documents: async () => w.service,
        processing: async () => ({ service: w.processing, executor: w.executor }),
        billing: async () => ({ expireGraces: async () => 0 }),
        ops: async () => quietOps,
        secret: () => SECRET,
        log: createLogger(() => {}),
      },
    );

  it("ops: the run tells the operator's checks how many stuck sheets it had to fail", async () => {
    const { w, user, sheetId } = await setup();
    await w.processing.request({ userId: user, sheetId });
    await w.store.processing.claimNext({ now: w.now, perUser: 3 });
    w.advance(6 * MINUTE);
    const seen: number[] = [];
    const response = await handleMaintenance(
      new Request(`${ORIGIN}/api/cron/maintenance`, {
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      {
        documents: async () => w.service,
        processing: async () => ({ service: w.processing, executor: w.executor }),
        billing: async () => ({ expireGraces: async () => 0 }),
        ops: async () => ({
          checkAlerts: async ({ sweptThisRun }) => {
            seen.push(sweptThisRun);
            return ["stuck_sheets" as const];
          },
          purgeCounters: async () => 7,
        }),
        secret: () => SECRET,
        log: createLogger(() => {}),
      },
    );
    expect(await response.json()).toMatchObject({
      sweptSheets: 1,
      alerts: ["stuck_sheets"],
      purgedCounters: 7,
    });
    expect(seen).toEqual([1]);
  });

  it("ops: an operator's check that fails does not stop the run, but the run says so with a 500", async () => {
    const { w } = await setup();
    const response = await handleMaintenance(
      new Request(`${ORIGIN}/api/cron/maintenance`, {
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      {
        documents: async () => w.service,
        processing: async () => ({ service: w.processing, executor: w.executor }),
        billing: async () => ({ expireGraces: async () => 0 }),
        ops: async () => ({
          checkAlerts: async () => {
            throw new Error("stats down");
          },
          purgeCounters: async () => 0,
        }),
        secret: () => SECRET,
        log: createLogger(() => {}),
      },
    );
    expect(response.status).toBe(500);
  });

  it("starts the executor when sheets are waiting: a lost after() never strands a queued sheet", async () => {
    const { w, user, sheetId } = await setup();
    await w.processing.request({ userId: user, sheetId });
    expect(await w.statusOf(user, sheetId)).toBe("queued");
    const response = await maintain(w);
    expect(await response.json()).toEqual({
      reapedUploads: 0,
      sweptSheets: 0,
      processedSheets: 1,
      expiredSubscriptions: 0,
      alerts: [],
      purgedCounters: 0,
    });
    expect(await w.statusOf(user, sheetId)).toBe("ready");
    expect(await w.balanceOf(user)).toBe(4);
  });

  it("maintenance: a sheet stuck in processing for more than 5 minutes fails, is given back and is not run again by the same pass", async () => {
    const { w, user, sheetId } = await setup();
    await w.processing.request({ userId: user, sheetId });
    await w.store.processing.claimNext({ now: w.now, perUser: 3 });
    expect(await w.statusOf(user, sheetId)).toBe("processing");

    w.advance(6 * MINUTE);
    const response = await maintain(w);
    expect(await response.json()).toEqual({
      reapedUploads: 0,
      sweptSheets: 1,
      processedSheets: 0,
      expiredSubscriptions: 0,
      alerts: [],
      purgedCounters: 0,
    });
    expect(await w.statusOf(user, sheetId)).toBe("failed");
    expect(await w.balanceOf(user)).toBe(5);
  });

  it("one failing step does not stop the others, and the answer is a plain 500", async () => {
    const { w, user, sheetId } = await setup();
    await w.processing.request({ userId: user, sheetId });
    const broken = {
      reapAllStale: async () => {
        throw new Error("storage down");
      },
    } as unknown as ProcessingWorld["service"]; // reason: only the one method the cron calls
    const response = await handleMaintenance(
      new Request(`${ORIGIN}/api/cron/maintenance`, {
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      {
        documents: async () => broken,
        processing: async () => ({ service: w.processing, executor: w.executor }),
        billing: async () => ({ expireGraces: async () => 0 }),
        ops: async () => quietOps,
        secret: () => SECRET,
        log: createLogger(() => {}),
      },
    );
    expect(response.status).toBe(500);
    // The sheet was still processed.
    expect(await w.statusOf(user, sheetId)).toBe("ready");
  });
});
