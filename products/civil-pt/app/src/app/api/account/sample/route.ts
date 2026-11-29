import { handleOpenSample } from "@/lib/account/handlers";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handleOpenSample(request);
}
