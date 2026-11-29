import { describe, expect, it } from "vitest";
import type { SessionUser } from "@/lib/auth/types";
import { createLogger } from "@/lib/core/logger";
import {
  handleGeometryUrl,
  handleReturnCredit,
  handleSetGroupReview,
  handleTrust,
  type ReviewHandlerDeps,
} from "@/lib/review/handlers";
import { reviewWorld } from "../support/review-world";

const HOST = "rastoplan.test";
const ORIGIN = `https://${HOST}`;

function api(
  w: ReturnType<typeof reviewWorld>,
  userId: string | null,
): Partial<ReviewHandlerDeps> {
  const user: SessionUser | null = userId
    ? { id: userId, email: "x@y.pt", locale: "pt" }
    : null;
  return {
    review: async () => w.review,
    user: async () => user,
    log: createLogger(() => {}),
  };
}

const json = (
  path: string,
  method: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      host: HOST,
      origin: ORIGIN,
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const get = (path: string) =>
  new Request(`${ORIGIN}${path}`, { headers: { host: HOST, origin: ORIGIN } });

const problem = async (response: Response) => {
  expect(response.headers.get("content-type")).toBe("application/problem+json");
  return (await response.json()) as Record<string, unknown> & {
    status: number;
    code: string;
  };
};

async function setup() {
  const w = reviewWorld();
  const user = await w.trialUser(5);
  const made = await w.processed(user);
  return { w, user, ...made };
}

const reviewPath = (sheetId: string, groupId: string) =>
  `/api/sheets/${sheetId}/groups/${groupId}/review`;

describe("PUT /api/sheets/:id/groups/:groupId/review", () => {
  it("US-05.1: accepts a group and answers it with the progress", async () => {
    const { w, user, sheetId, groups } = await setup();
    const groupId = groups[0]?.id ?? "";
    const response = await handleSetGroupReview(
      json(reviewPath(sheetId, groupId), "PUT", { state: "confirmed" }),
      sheetId,
      groupId,
      api(w, user),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      group: expect.objectContaining({ id: groupId, reviewState: "confirmed" }),
      confirmed: 1,
      total: 3,
    });
  });

  it("US-05.2: any of the three states can be set, nothing else", async () => {
    const { w, user, sheetId, groups } = await setup();
    const groupId = groups[0]?.id ?? "";
    for (const state of ["rejected", "pending", "confirmed"]) {
      const ok = await handleSetGroupReview(
        json(reviewPath(sheetId, groupId), "PUT", { state }),
        sheetId,
        groupId,
        api(w, user),
      );
      expect(ok.status, state).toBe(200);
    }
    for (const bad of [
      { state: "done" },
      { state: "confirmed", areaM2: 1 },
      { areaM2: 1 },
      {},
      { state: 1 },
      [],
    ]) {
      const refused = await handleSetGroupReview(
        json(reviewPath(sheetId, groupId), "PUT", bad),
        sheetId,
        groupId,
        api(w, user),
      );
      expect(refused.status, JSON.stringify(bad)).toBe(400);
      expect((await problem(refused)).code).toBe("invalid_request");
    }
    expect(
      (
        await handleSetGroupReview(
          json(reviewPath(sheetId, groupId), "PUT", "{not json"),
          sheetId,
          groupId,
          api(w, user),
        )
      ).status,
    ).toBe(400);
  });

  it("T-14: another origin is 403, no session 401, a malformed id 404", async () => {
    const { w, user, sheetId, groups } = await setup();
    const groupId = groups[0]?.id ?? "";
    const forged = await handleSetGroupReview(
      json(
        reviewPath(sheetId, groupId),
        "PUT",
        { state: "confirmed" },
        {
          origin: "https://evil.example",
        },
      ),
      sheetId,
      groupId,
      api(w, user),
    );
    expect(forged.status).toBe(403);
    const anonymous = await handleSetGroupReview(
      json(reviewPath(sheetId, groupId), "PUT", { state: "confirmed" }),
      sheetId,
      groupId,
      api(w, null),
    );
    expect(anonymous.status).toBe(401);
    for (const [sheet, group] of [
      ["x", groupId],
      [sheetId, "x"],
      ["../etc", groupId],
    ] as const) {
      const response = await handleSetGroupReview(
        json(reviewPath(sheet, group), "PUT", { state: "confirmed" }),
        sheet,
        group,
        api(w, user),
      );
      expect(response.status, `${sheet} ${group}`).toBe(404);
    }
    expect(w.eventsNamed("group_confirmed")).toHaveLength(0);
  });

  it("US-02.6: another user's group is 404 and nothing changes", async () => {
    const { w, sheetId, groups } = await setup();
    const stranger = await w.trialUser(5);
    const groupId = groups[0]?.id ?? "";
    const response = await handleSetGroupReview(
      json(reviewPath(sheetId, groupId), "PUT", { state: "confirmed" }),
      sheetId,
      groupId,
      api(w, stranger),
    );
    expect(response.status).toBe(404);
    expect((await problem(response)).code).toBe("not_found");
  });

  it("answers 409 'not_reviewable' once the sheet was given back", async () => {
    const { w, user, sheetId, groups } = await setup();
    await w.review.returnCredit({ userId: user, sheetId });
    const groupId = groups[0]?.id ?? "";
    const response = await handleSetGroupReview(
      json(reviewPath(sheetId, groupId), "PUT", { state: "confirmed" }),
      sheetId,
      groupId,
      api(w, user),
    );
    expect(response.status).toBe(409);
    expect(await problem(response)).toMatchObject({
      code: "conflict",
      reason: "not_reviewable",
    });
  });

  it("T-07: 429 with Retry-After over the hourly limit", async () => {
    const w = reviewWorld({ review: { actionsPerHour: 1 } });
    const user = await w.trialUser(5);
    const { sheetId, groups } = await w.processed(user);
    const groupId = groups[0]?.id ?? "";
    const send = () =>
      handleSetGroupReview(
        json(reviewPath(sheetId, groupId), "PUT", { state: "confirmed" }),
        sheetId,
        groupId,
        api(w, user),
      );
    expect((await send()).status).toBe(200);
    const over = await send();
    expect(over.status).toBe(429);
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("an internal failure is a bare 500 that says nothing about the cause", async () => {
    const { w, user, sheetId, groups } = await setup();
    const groupId = groups[0]?.id ?? "";
    const response = await handleSetGroupReview(
      json(reviewPath(sheetId, groupId), "PUT", { state: "confirmed" }),
      sheetId,
      groupId,
      {
        ...api(w, user),
        review: async () => {
          throw new Error("secret detail with a@b.pt");
        },
      },
    );
    expect(response.status).toBe(500);
    expect(JSON.stringify(await problem(response))).not.toContain("secret");
  });
});

describe("POST /api/sheets/:id/trust", () => {
  it("US-05.3: answers 204 and activates the account", async () => {
    const { w, user, sheetId, groups } = await setup();
    await w.confirm(user, sheetId, groups, 3);
    const response = await handleTrust(
      json(`/api/sheets/${sheetId}/trust`, "POST", { answer: "yes" }),
      sheetId,
      api(w, user),
    );
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(w.eventsNamed("activation_reached")).toHaveLength(1);
  });

  it("US-05.3: the second answer for a sheet is 409 and names the first", async () => {
    const { w, user, sheetId, groups } = await setup();
    await w.confirm(user, sheetId, groups, 3);
    const send = (answer: string) =>
      handleTrust(
        json(`/api/sheets/${sheetId}/trust`, "POST", { answer }),
        sheetId,
        api(w, user),
      );
    await send("almost");
    const again = await send("no");
    expect(again.status).toBe(409);
    expect(await problem(again)).toMatchObject({
      code: "conflict",
      reason: "already_answered",
      answer: "almost",
    });
  });

  it("validates the answer, the origin, the session and the owner", async () => {
    const { w, user, sheetId } = await setup();
    const stranger = await w.trialUser(5);
    const send = (body: unknown, who: string | null, headers = {}) =>
      handleTrust(
        json(`/api/sheets/${sheetId}/trust`, "POST", body, headers),
        sheetId,
        api(w, who),
      );
    expect((await send({ answer: "maybe" }, user)).status).toBe(400);
    expect((await send({ answer: "yes", sample: false }, user)).status).toBe(400);
    expect(
      (await send({ answer: "yes" }, user, { origin: "https://evil.example" })).status,
    ).toBe(403);
    expect((await send({ answer: "yes" }, null)).status).toBe(401);
    expect((await send({ answer: "yes" }, stranger)).status).toBe(404);
    expect(w.eventsNamed("trust_check_answered")).toHaveLength(0);
  });

  it("a sheet that is not processed cannot be answered: 409 'not_ready'", async () => {
    const w = reviewWorld();
    const user = await w.trialUser(5);
    const made = await w.sheetsFrom(
      user,
      (await import("../../fixtures/sheets")).vectorA2(),
    );
    const sheetId = made.sheets[0]?.id ?? "";
    const response = await handleTrust(
      json(`/api/sheets/${sheetId}/trust`, "POST", { answer: "yes" }),
      sheetId,
      api(w, user),
    );
    expect(response.status).toBe(409);
    expect(await problem(response)).toMatchObject({ reason: "not_ready" });
  });
});

describe("POST /api/sheets/:id/return-credit", () => {
  it("US-05.7: gives the sheet back and answers it marked", async () => {
    const { w, user, sheetId } = await setup();
    const response = await handleReturnCredit(
      json(`/api/sheets/${sheetId}/return-credit`, "POST", {}),
      sheetId,
      api(w, user),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      sheet: expect.objectContaining({ id: sheetId, creditReturned: true }),
      already: false,
    });
    expect(await w.balanceOf(user)).toBe(5);
  });

  it("US-05.7: a sheet with a confirmed group is 409 'has_confirmed' and keeps its charge", async () => {
    const { w, user, sheetId, groups } = await setup();
    await w.confirm(user, sheetId, groups, 1);
    const response = await handleReturnCredit(
      json(`/api/sheets/${sheetId}/return-credit`, "POST", {}),
      sheetId,
      api(w, user),
    );
    expect(response.status).toBe(409);
    expect(await problem(response)).toMatchObject({
      code: "conflict",
      reason: "has_confirmed",
    });
    expect(await w.balanceOf(user)).toBe(4);
  });

  it("US-05.7: the fourth return to one lot is 409 'return_limit'", async () => {
    const w = reviewWorld();
    const user = await w.trialUser(5);
    const sheets = [];
    for (let i = 0; i < 4; i += 1) sheets.push(await w.processed(user));
    const send = (sheetId: string) =>
      handleReturnCredit(
        json(`/api/sheets/${sheetId}/return-credit`, "POST", {}),
        sheetId,
        api(w, user),
      );
    for (const sheet of sheets.slice(0, 3))
      expect((await send(sheet.sheetId)).status).toBe(200);
    const fourth = await send(sheets[3]?.sheetId ?? "");
    expect(fourth.status).toBe(409);
    expect(await problem(fourth)).toMatchObject({ reason: "return_limit" });
  });

  it("validates the body, the origin, the session and the owner", async () => {
    const { w, user, sheetId } = await setup();
    const stranger = await w.trialUser(5);
    const send = (body: unknown, who: string | null, headers = {}) =>
      handleReturnCredit(
        json(`/api/sheets/${sheetId}/return-credit`, "POST", body, headers),
        sheetId,
        api(w, who),
      );
    expect((await send({ force: true }, user)).status).toBe(400);
    expect((await send({}, user, { origin: "https://evil.example" })).status).toBe(403);
    expect((await send({}, null)).status).toBe(401);
    expect((await send({}, stranger)).status).toBe(404);
    expect(await w.balanceOf(user)).toBe(4);
  });
});

describe("GET /api/sheets/:id/geometry-url", () => {
  it("gives a short-lived signed URL to the owner", async () => {
    const { w, user, sheetId } = await setup();
    const response = await handleGeometryUrl(
      get(`/api/sheets/${sheetId}/geometry-url`),
      sheetId,
      api(w, user),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { url: string; expiresAt: string };
    expect(body.url).toContain("/geometry/");
    expect(Date.parse(body.expiresAt) - w.now.getTime()).toBeLessThanOrEqual(600_000);
  });

  it("401 without a session; 404 for another user's sheet and for a malformed id", async () => {
    const { w, user, sheetId } = await setup();
    const stranger = await w.trialUser(5);
    const url = (id: string) => get(`/api/sheets/${id}/geometry-url`);
    expect((await handleGeometryUrl(url(sheetId), sheetId, api(w, null))).status).toBe(
      401,
    );
    expect(
      (await handleGeometryUrl(url(sheetId), sheetId, api(w, stranger))).status,
    ).toBe(404);
    expect((await handleGeometryUrl(url("nope"), "nope", api(w, user))).status).toBe(404);
  });
});
