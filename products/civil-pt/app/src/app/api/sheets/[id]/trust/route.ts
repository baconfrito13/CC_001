import { handleTrust } from "@/lib/review/handlers";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handleTrust(request, (await params).id);
}
