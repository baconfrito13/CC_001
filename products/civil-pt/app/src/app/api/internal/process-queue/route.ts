import { handleProcessQueue } from "@/lib/processing/handlers";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Runs the executor once (CRON_SECRET only, T-16). The minute cron reaches it through maintenance. */
export async function POST(request: Request) {
  return handleProcessQueue(request);
}
