import { handleSetGroupReview } from "@/lib/review/handlers";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; groupId: string }> };

export async function PUT(request: Request, { params }: Context) {
  const { id, groupId } = await params;
  return handleSetGroupReview(request, id, groupId);
}
