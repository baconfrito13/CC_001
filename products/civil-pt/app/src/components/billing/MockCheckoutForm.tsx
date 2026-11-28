"use client";

import { useId, useState } from "react";
import type { BillingCopy } from "@/content/app/billing";
import { button, input } from "../ui";

/**
 * The card form of the test-mode payment page. It stands in for Stripe's hosted page: the card is
 * never stored or sent anywhere but the test endpoint, which only accepts Stripe's test card.
 */
export function MockCheckoutForm(props: {
  sessionId: string;
  copy: BillingCopy["mock"]["checkout"];
  payLabel: string;
}) {
  const { copy } = props;
  const id = useId();
  const [state, setState] = useState<"idle" | "paying" | "declined" | "error">("idle");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setState("paying");
    try {
      const response = await fetch("/api/dev/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pay",
          session: props.sessionId,
          card: String(data.get("card") ?? ""),
        }),
      });
      const result = (await response.json()) as { ok?: boolean; redirect?: string };
      if (result.ok && result.redirect) {
        window.location.assign(result.redirect);
        return;
      }
      setState(result.ok === false ? "declined" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div>
        <label htmlFor={`${id}-card`} className="mb-1 block text-sm font-medium">
          {copy.card}
        </label>
        <input
          id={`${id}-card`}
          name="card"
          inputMode="numeric"
          autoComplete="cc-number"
          aria-describedby={`${id}-card-hint`}
          className={input}
        />
        <p id={`${id}-card-hint`} className="mt-1 text-sm text-muted-foreground">
          {copy.cardHint}
        </p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-expiry`} className="mb-1 block text-sm font-medium">
            {copy.expiry}
          </label>
          <input
            id={`${id}-expiry`}
            name="expiry"
            autoComplete="cc-exp"
            placeholder="12/30"
            className={input}
          />
        </div>
        <div>
          <label htmlFor={`${id}-cvc`} className="mb-1 block text-sm font-medium">
            {copy.cvc}
          </label>
          <input
            id={`${id}-cvc`}
            name="cvc"
            inputMode="numeric"
            autoComplete="cc-csc"
            placeholder="123"
            className={input}
          />
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-vat`} className="mb-1 block text-sm font-medium">
          {copy.vatId}
        </label>
        <input
          id={`${id}-vat`}
          name="vatId"
          aria-describedby={`${id}-vat-hint`}
          className={input}
        />
        <p id={`${id}-vat-hint`} className="mt-1 text-sm text-muted-foreground">
          {copy.vatIdHint}
        </p>
      </div>
      <button
        type="submit"
        disabled={state === "paying"}
        className={`${button.primary} w-full`}
      >
        {state === "paying" ? copy.paying : props.payLabel}
      </button>
      <p
        role="status"
        data-testid="mock-checkout-message"
        className="min-h-5 text-sm font-medium text-red-800 dark:text-red-300"
      >
        {state === "declined" ? copy.declined : state === "error" ? copy.declined : ""}
      </p>
    </form>
  );
}
