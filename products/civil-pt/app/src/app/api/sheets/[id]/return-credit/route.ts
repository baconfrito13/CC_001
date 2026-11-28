import { handleReturnCredit } from "@/lib/review/handlers";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handleReturnCredit(request, (await params).id);
}
