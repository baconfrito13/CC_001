import { contact, type Locale, site } from "@/config/site";
import { accountCopy } from "@/content/app/account";
import type { EmailMessage } from "@/lib/email/types";
import { fill } from "@/lib/format";

/**
 * The email that confirms an account was erased (US-15 criterion 2). It is sent to the address
 * the account had, after the data is gone: plain text, no names of projects or files, nothing
 * the person could not already know.
 */
export function accountDeletedEmail(input: { to: string; locale: Locale }): EmailMessage {
  const copy = accountCopy[input.locale].email;
  const values = { name: site.name, support: contact.supportEmail };
  return {
    to: input.to,
    subject: fill(copy.subject, values),
    text: [
      fill(copy.body, values),
      fill(copy.kept, values),
      fill(copy.help, values),
    ].join("\n\n"),
  };
}
