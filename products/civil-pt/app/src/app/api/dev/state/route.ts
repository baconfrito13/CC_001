import { problem } from "@/lib/core/problem";
import { devRoutesEnabled } from "@/lib/dev";
import { getEnv } from "@/lib/env";
import { getEvents } from "@/lib/events";
import { getObjectStorage } from "@/lib/storage";
import { MemoryObjectStorage } from "@/lib/storage/memory";
import { BUCKETS, type Bucket } from "@/lib/storage/types";

export const dynamic = "force-dynamic";

/**
 * Test mode only (see src/lib/dev.ts): what the server holds that a browser cannot see, so the
 * e2e tests can prove "nothing stays stored" and "the event was recorded". The events carry no
 * personal data by construction (src/lib/events.ts).
 */
export async function GET(request: Request) {
  if (!devRoutesEnabled(getEnv())) return problem(404, "not_found");
  const storage = await getObjectStorage();
  if (!(storage instanceof MemoryObjectStorage)) return problem(404, "not_found");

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
