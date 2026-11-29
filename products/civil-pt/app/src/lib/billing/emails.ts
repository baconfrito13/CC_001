import { contact, type Locale, pricing, site } from "@/config/site";
import type { EmailMessage } from "@/lib/email/types";
import { fill } from "@/lib/format";
import { formatLongDate } from "./dates";
import type { PlanKey } from "./plans";

/**
 * The one payment email: the card failed (US-08 criterion 8). Plain text only, with the date the
 * access lasts until and the way to update the card. No amounts and no card details: the email
 * carries as little as it can.
 */

const COPY: Record<
  Locale,
  { subject: string; body: string; update: string; help: string }
> = {
  pt: {
    subject: "O pagamento da sua subscrição {name} falhou",
    body: "Olá,\n\nNão foi possível cobrar a sua subscrição {plan} do {name}. Atualize o cartão até {date}; o acesso mantém-se até lá e as folhas que já tem continuam utilizáveis.",
    update: "Atualizar o cartão: {url}",
    help: "Se precisar de ajuda, responda a este email ou escreva para {support}.",
  },
  en: {
    subject: "The payment for your {name} subscription failed",
    body: "Hello,\n\nWe could not charge your {plan} subscription to {name}. Update your card by {date}; access continues until then and the sheets you already have stay usable.",
    update: "Update your card: {url}",
    help: "If you need help, reply to this email or write to {support}.",
  },
};

export function paymentFailedEmail(input: {
  to: string;
  locale: Locale;
  plan: PlanKey;
  graceUntil: Date;
  /** Absolute address of the account page (`https://…/pt/app/conta`). */
  accountUrl: string;
}): EmailMessage {
  const copy = COPY[input.locale];
  const planName = pricing.plans.find((plan) => plan.id === input.plan)?.name[
    input.locale
  ];
  const values = {
    name: site.name,
    plan: planName ?? input.plan,
    date: formatLongDate(input.graceUntil, input.locale),
    url: input.accountUrl,
    support: contact.supportEmail,
  };
  return {
    to: input.to,
    subject: fill(copy.subject, values),
    text: [
      fill(copy.body, values),
      fill(copy.update, values),
      fill(copy.help, values),
    ].join("\n\n"),
  };
}
