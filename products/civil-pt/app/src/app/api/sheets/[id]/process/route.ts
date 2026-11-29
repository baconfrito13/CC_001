import { handleProcessSheet } from "@/lib/processing/handlers";

export const dynamic = "force-dynamic";
/**
 * With PROCESSING_MODE=after the sheet runs in `after()`, which lives as long as the route:
 * 300 s is the Vercel Pro limit and the engine's own budget (240 s) fits inside it.
 */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handleProcessSheet(request, (await params).id);
}
