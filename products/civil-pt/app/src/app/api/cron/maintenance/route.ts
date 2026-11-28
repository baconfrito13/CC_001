import { handleMaintenance } from "@/lib/documents/maintenance";

export const dynamic = "force-dynamic";
/** The minute cron also runs the executor when sheets are waiting: it needs the full budget. */
export const maxDuration = 300;

export function GET(request: Request) {
  return handleMaintenance(request);
}
