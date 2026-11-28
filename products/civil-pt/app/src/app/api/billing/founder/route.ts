import { handleFounder } from "@/lib/billing/handlers";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleFounder(request);
}
