import { z } from "zod";
import { problem } from "@/lib/core/problem";
import { devRoutesEnabled } from "@/lib/dev";
import { getEmailSender } from "@/lib/email";
import { isConsoleEmailSender } from "@/lib/email/console";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Test mode only (see src/lib/dev.ts): the last email sent to an address, so the e2e tests can
 * read the sign-in code and link the way a person reads their inbox.
 */
export function GET(request: Request) {
  if (!devRoutesEnabled(getEnv()))
    return problem(404, "not_found", { detail: "disabled" });
  const sender = getEmailSender();
  if (!isConsoleEmailSender(sender)) {
    return problem(404, "not_found", { detail: "not the console sender" });
  }
  const to = z.email().safeParse(new URL(request.url).searchParams.get("to"));
  if (!to.success) return problem(400, "invalid_request");
  const message = sender.lastTo(to.data);
  if (!message) return problem(404, "not_found", { detail: "no message" });
  const count = sender.outbox.filter(
    (sent) => sent.to.toLowerCase() === to.data.toLowerCase(),
  ).length;
  return Response.json(
    { to: message.to, subject: message.subject, text: message.text, count },
    { headers: { "Cache-Control": "no-store" } },
  );
}
