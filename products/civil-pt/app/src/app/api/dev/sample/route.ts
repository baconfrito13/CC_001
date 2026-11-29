import { z } from "zod";
import { problem, zodErrors } from "@/lib/core/problem";
import { getDataStore } from "@/lib/data";
import { isMemoryDataStore } from "@/lib/data/memory";
import { devRoutesEnabled } from "@/lib/dev";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

const BodySchema = z.strictObject({ projectId: z.uuid() });

/**
 * Test mode only (see src/lib/dev.ts): make one project the sample project, which US-11 (a
 * Should, slice S-08) will create itself. Until then this is the only way to see what US-05
 * criterion 4 says about it: the trust answer is recorded as a sample and never activates.
 * Scoped to a project because tests run in parallel.
 */
export async function POST(request: Request) {
  if (!devRoutesEnabled(getEnv())) return problem(404, "not_found");
  const store = await getDataStore();
  if (!isMemoryDataStore(store)) return problem(404, "not_found");
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  if (!store.workspace.markSample(parsed.data.projectId)) {
    return problem(404, "not_found");
  }
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
