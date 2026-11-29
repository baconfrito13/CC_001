import { z } from "zod";
import { problem, zodErrors } from "@/lib/core/problem";
import { devRoutesEnabled } from "@/lib/dev";
import { getEnv } from "@/lib/env";
import { releaseHold, setHold } from "@/lib/processing/holds";

export const dynamic = "force-dynamic";

const BodySchema = z.strictObject({
  sheetId: z.uuid(),
  /** hold: stop the sheet after it is claimed; fail: make its next run fail; release: go on. */
  action: z.enum(["hold", "fail", "release"]),
});

/**
 * Test mode only (see src/lib/dev.ts): control one sheet's run, so the e2e suite can look at
 * "A processar" for as long as it likes and prove what happens when processing breaks (US-04
 * criteria 4 and 5). Scoped to a sheet because tests run in parallel and must not slow each
 * other down.
 */
export async function POST(request: Request) {
  if (!devRoutesEnabled(getEnv())) return problem(404, "not_found");
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  const { sheetId, action } = parsed.data;
  if (action === "release") releaseHold(sheetId);
  else setHold(sheetId, action);
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
