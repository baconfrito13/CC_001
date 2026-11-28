import { handleGeometryUrl } from "@/lib/review/handlers";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  return handleGeometryUrl(request, (await params).id);
}
