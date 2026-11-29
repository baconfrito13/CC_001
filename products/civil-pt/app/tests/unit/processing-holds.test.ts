import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/dev/processing/route";
import { applyHold, MAX_HOLD_MS, releaseHold, setHold } from "@/lib/processing/holds";

const SHEET = "3f2a1c9e-0000-4000-8000-0000000000a1";
const OTHER = "3f2a1c9e-0000-4000-8000-0000000000a2";

afterEach(() => {
  releaseHold(SHEET);
  releaseHold(OTHER);
  vi.useRealTimers();
});

const settled = async (promise: Promise<unknown>) => {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  return done;
};

describe("test-mode holds on a sheet's run (what the e2e suite uses to watch 'A processar')", () => {
  it("a sheet nobody touched is not delayed", async () => {
    await expect(applyHold(SHEET)).resolves.toBeUndefined();
  });

  it("a held sheet waits until it is released, and only that sheet", async () => {
    setHold(SHEET, "hold");
    const held = applyHold(SHEET);
    expect(await settled(held)).toBe(false);
    expect(await settled(applyHold(OTHER))).toBe(true);
    releaseHold(SHEET);
    await expect(held).resolves.toBeUndefined();
    // After the release the sheet is free again.
    await expect(applyHold(SHEET)).resolves.toBeUndefined();
  });

  it("every run waiting on the sheet is let go by one release", async () => {
    setHold(SHEET, "hold");
    const first = applyHold(SHEET);
    const second = applyHold(SHEET);
    releaseHold(SHEET);
    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined]);
  });

  it("'fail' makes the next run throw once, then forgets it", async () => {
    setHold(SHEET, "fail");
    await expect(applyHold(SHEET)).rejects.toThrow(/injected failure/);
    await expect(applyHold(SHEET)).resolves.toBeUndefined();
  });

  it("a hold nobody releases ends by itself, so a forgotten test cannot stall the executor", async () => {
    vi.useFakeTimers();
    setHold(SHEET, "hold");
    const held = applyHold(SHEET);
    await vi.advanceTimersByTimeAsync(MAX_HOLD_MS + 1);
    await expect(held).resolves.toBeUndefined();
  });
});

describe("POST /api/dev/processing", () => {
  const post = (body: unknown) =>
    POST(
      new Request("http://localhost/api/dev/processing", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    );

  it("holds, fails and releases a sheet", async () => {
    expect((await post({ sheetId: SHEET, action: "hold" })).status).toBe(200);
    const held = applyHold(SHEET);
    expect(await settled(held)).toBe(false);
    expect((await post({ sheetId: SHEET, action: "release" })).status).toBe(200);
    await expect(held).resolves.toBeUndefined();

    expect((await post({ sheetId: SHEET, action: "fail" })).status).toBe(200);
    await expect(applyHold(SHEET)).rejects.toThrow();
  });

  it("rejects anything that is not a known action on a uuid", async () => {
    for (const body of [
      "not json",
      {},
      { sheetId: "x", action: "hold" },
      { sheetId: SHEET, action: "explode" },
      { sheetId: SHEET, action: "hold", extra: 1 },
    ]) {
      expect((await post(body)).status, JSON.stringify(body)).toBe(400);
    }
  });
});
