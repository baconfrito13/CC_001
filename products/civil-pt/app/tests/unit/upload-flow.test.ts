import { describe, expect, it } from "vitest";
import { runUpload, type UploadTransport } from "@/components/projects/upload";

const file = new File([new Uint8Array(2048)], "planta-4-folhas.pdf", {
  type: "application/pdf",
});
const document = { id: "d1", fileName: "planta-4-folhas.pdf", sheets: [] };

/** A transport that records every call and answers from a script. */
function script(answers: {
  register?: { status: number; body?: unknown } | "network";
  put?: { ok: boolean } | "throw";
  finalize?: { status: number; body?: unknown } | "network";
}) {
  const calls: string[] = [];
  const bodies: unknown[] = [];
  const transport: UploadTransport = {
    async request(method, path, body) {
      calls.push(`${method} ${path.replace(/documents\/[^/]+/, "documents/ID")}`);
      bodies.push(body);
      if (path.endsWith("/abort")) return { status: 204, body: null };
      const answer = path.endsWith("/finalize") ? answers.finalize : answers.register;
      if (answer === "network" || answer === undefined) throw new Error("network down");
      return { status: answer.status, body: answer.body ?? null };
    },
    async put(url, _file, onProgress) {
      calls.push(`PUT ${url}`);
      onProgress(0.5);
      if (answers.put === "throw") throw new Error("connection reset");
      return answers.put ?? { ok: true };
    },
  };
  return { transport, calls, bodies };
}

const registered = {
  status: 201,
  body: {
    documentId: "11111111-1111-4111-8111-111111111111",
    uploadUrl: "/storage/signed?x=1",
  },
};

const run = (s: ReturnType<typeof script>) => {
  const progress: number[] = [];
  let checking = 0;
  return {
    promise: runUpload({
      projectId: "p1",
      file,
      transport: s.transport,
      onProgress: (f) => progress.push(f),
      onChecking: () => {
        checking += 1;
      },
    }),
    progress,
    get checking() {
      return checking;
    },
  };
};

describe("runUpload (US-02)", () => {
  it("US-02.1: registers, sends the file to the signed URL only, then finalizes; requests to the app carry no file", async () => {
    const s = script({
      register: registered,
      finalize: { status: 200, body: { document } },
    });
    const r = run(s);
    expect(await r.promise).toEqual({ status: "ready", document });
    expect(s.calls).toEqual([
      "POST /api/projects/p1/documents",
      "PUT /storage/signed?x=1",
      "POST /api/documents/ID/finalize",
    ]);
    expect(s.bodies[0]).toEqual({ fileName: "planta-4-folhas.pdf", sizeBytes: 2048 });
    for (const body of s.bodies)
      expect(JSON.stringify(body ?? "").length).toBeLessThan(1000);
    expect(r.progress).toEqual([0.5]);
    expect(r.checking).toBe(1);
  });

  it("US-02.3: a refusal at registration sends nothing to storage", async () => {
    const s = script({
      register: { status: 422, body: { code: "upload_rejected", reason: "type" } },
    });
    expect(await run(s).promise).toEqual({ status: "rejected" });
    expect(s.calls).toEqual(["POST /api/projects/p1/documents"]);
  });

  it("US-02.3: a refusal at finalize (pages) is 'rejected'; the server already removed the object", async () => {
    const s = script({ register: registered, finalize: { status: 422 } });
    expect(await run(s).promise).toEqual({ status: "rejected" });
    expect(s.calls.some((c) => c.endsWith("/abort"))).toBe(false);
  });

  it("US-02.4: when the transfer fails the partial object is dropped at once and the person is told it was interrupted", async () => {
    for (const put of [{ ok: false }, "throw" as const]) {
      const s = script({ register: registered, put });
      expect(await run(s).promise).toEqual({ status: "interrupted" });
      expect(s.calls).toEqual([
        "POST /api/projects/p1/documents",
        "PUT /storage/signed?x=1",
        "POST /api/documents/ID/abort",
      ]);
    }
  });

  it("US-02.4: if finalize cannot be reached, the upload is aborted and reported as interrupted", async () => {
    const s = script({ register: registered, finalize: "network" });
    expect(await run(s).promise).toEqual({ status: "interrupted" });
    expect(s.calls.at(-1)).toBe("POST /api/documents/ID/abort");
  });

  it("US-02.4: a 409 from finalize (too late, or the object is gone) is 'interrupted'", async () => {
    const s = script({ register: registered, finalize: { status: 409 } });
    expect(await run(s).promise).toEqual({ status: "interrupted" });
  });

  it("maps rate limits and failures without hiding them", async () => {
    expect(await run(script({ register: { status: 429 } })).promise).toEqual({
      status: "rate_limited",
    });
    expect(
      await run(script({ register: registered, finalize: { status: 429 } })).promise,
    ).toEqual({
      status: "rate_limited",
    });
    expect(await run(script({ register: { status: 500 } })).promise).toEqual({
      status: "error",
    });
    expect(await run(script({ register: "network" })).promise).toEqual({
      status: "error",
    });
    expect(await run(script({ register: { status: 201, body: {} } })).promise).toEqual({
      status: "error",
    });
    const s = script({ register: registered, finalize: { status: 500 } });
    expect(await run(s).promise).toEqual({ status: "error" });
    expect(s.calls.at(-1)).toBe("POST /api/documents/ID/abort");
  });
});
