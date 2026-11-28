import { handleDeleteNode, handleUpdateNode } from "@/lib/map/handlers";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; nodeId: string }> };

export async function PATCH(request: Request, { params }: Context) {
  const { id, nodeId } = await params;
  return handleUpdateNode(request, id, nodeId);
}

export async function DELETE(request: Request, { params }: Context) {
  const { id, nodeId } = await params;
  return handleDeleteNode(request, id, nodeId);
}
