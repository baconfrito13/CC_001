import { handleDeleteAccount } from "@/lib/account/handlers";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handleDeleteAccount(request);
}
