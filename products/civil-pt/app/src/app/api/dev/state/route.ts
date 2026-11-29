import { z } from "zod";
import { problem, zodErrors } from "@/lib/core/problem";
import { getDataStore } from "@/lib/data";
import { isMemoryDataStore } from "@/lib/data/memory";
import { devRoutesEnabled } from "@/lib/dev";
import { getEnv } from "@/lib/env";
import { getEvents } from "@/lib/events";
import { getObjectStorage } from "@/lib/storage";
import { isMemoryObjectStorage } from "@/lib/storage/memory";
import { BUCKETS, type Bucket } from "@/lib/storage/types";

export const dynamic = "force-dynamic";

/**
 * Test mode only (see src/lib/dev.ts): what the server holds that a browser cannot see, so the
 * e2e tests can prove "nothing stays stored" and "the event was recorded". The events carry no
 * personal data by construction (src/lib/events.ts).
 */
export async function GET(request: Request) {
  if (!devRoutesEnabled(getEnv())) return problem(404, "not_found");

  // `?balance=<email>`: the sheets that account can still use (US-08: "the balance is unchanged").
  const balanceOf = new URL(request.url).searchParams.get("balance");
  if (balanceOf !== null) {
    const store = await getDataStore();
    const user = isMemoryDataStore(store)
      ? store.directory.findByEmail(balanceOf)
      : undefined;
    if (!(isMemoryDataStore(store) && user)) return problem(404, "not_found");
    const balance = await store.ledger.balance({ userId: user.id, now: new Date() });
    return Response.json(
      { available: balance.available, frozen: balance.frozen },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // `?activated=<email>`: when that account was activated (US-05 criteria 3 and 4), if ever.
  const activatedOf = new URL(request.url).searchParams.get("activated");
  if (activatedOf !== null) {
    const store = await getDataStore();
    const user = isMemoryDataStore(store)
      ? store.directory.findByEmail(activatedOf)
      : undefined;
    if (!(isMemoryDataStore(store) && user)) return problem(404, "not_found");
    const at = store.review.activatedAt(user.id);
    return Response.json(
      { activated: at !== undefined, at: at?.toISOString() ?? null },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // `?isolation`: where this server reads PDFs. `worker` is what production runs (V-01): a suite
  // that quietly ran on `inline` would prove nothing about the thread that reads hostile files.
  if (new URL(request.url).searchParams.has("isolation")) {
    return Response.json(
      { pdfIsolation: getEnv().PDF_ISOLATION },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const storage = await getObjectStorage();
  if (!isMemoryObjectStorage(storage)) return problem(404, "not_found");

  // `?files=<email>`: the objects (as `<bucket>/<path>`) that account owns, so a test can check
  // after an erasure (US-15) that every one of them is gone, by asking for each with `?object=`.
  const filesOf = new URL(request.url).searchParams.get("files");
  if (filesOf !== null) {
    const store = await getDataStore();
    const user = isMemoryDataStore(store)
      ? store.directory.findByEmail(filesOf)
      : undefined;
    if (!(isMemoryDataStore(store) && user)) return problem(404, "not_found");
    return Response.json(
      { objects: storage.keysUnder(`${user.id}/`) },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  // `?object=uploads/<path>`: does that one object exist? (The counts below are global, which
  // parallel tests cannot rely on.)
  const object = new URL(request.url).searchParams.get("object");
  if (object !== null) {
    const [bucket = "", ...rest] = object.split("/");
    const known = (BUCKETS as readonly string[]).includes(bucket);
    return Response.json(
      { exists: known && storage.has(bucket as Bucket, rest.join("/")) }, // reason: checked against BUCKETS
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  return Response.json(
    {
      objects: { uploads: storage.count("uploads"), geometry: storage.count("geometry") },
      events: getEvents().memory.events.map((event) => ({
        name: event.name,
        props: event.props,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const BackdateSchema = z.strictObject({
  projectId: z.uuid(),
  backdateUploadsSeconds: z.number().int().min(1).max(86_400),
});

/**
 * Test mode only: make the unfinished uploads of ONE project look older, so a test can see what
 * the project page does with an upload that nobody finished ten minutes ago (US-02 criterion 4).
 * Scoped to a project because tests run in parallel and must not age each other's uploads.
 */
export async function POST(request: Request) {
  if (!devRoutesEnabled(getEnv())) return problem(404, "not_found");
  const store = await getDataStore();
  if (!isMemoryDataStore(store)) return problem(404, "not_found");
  const parsed = BackdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  const moved = store.workspace.backdatePending(
    parsed.data.projectId,
    parsed.data.backdateUploadsSeconds * 1000,
  );
  return Response.json(
    { backdated: moved },
    { headers: { "Cache-Control": "no-store" } },
  );
}
