import { handleProjectSheets } from "@/lib/processing/handlers";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** The state of the sheets of a project: the page asks every 3 seconds while one is running. */
export async function GET(request: Request, { params }: Context) {
  return handleProjectSheets(request, (await params).id);
}
