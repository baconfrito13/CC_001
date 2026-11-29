import { handleCheckout } from "@/lib/billing/handlers";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handleCheckout(request);
}
