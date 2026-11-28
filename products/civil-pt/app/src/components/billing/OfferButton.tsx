"use client";

import Link from "next/link";
import { useState } from "react";
import { track } from "@/lib/track";
import { button } from "../ui";
import { startCheckout } from "./checkout-client";

export interface OfferButtonProps {
  offerId: string;
  locale: string;
  label: string;
  highlighted: boolean;
  redirectingLabel: string;
  errors: { generic: string; rateLimited: string; alreadySubscribed: string };
  accountHref: string;
  accountLabel: string;
}

/**
 * Chooses an offer: asks the server for a payment page and goes there. Someone who is not signed
 * in goes to the sign-in page and comes back with the choice already made (US-12 criterion 3).
 */
export function OfferButton(props: OfferButtonProps) {
  const [state, setState] = useState<
    "idle" | "loading" | "generic" | "rateLimited" | "alreadySubscribed"
  >("idle");

  async function choose() {
    setState("loading");
    track("checkout_start", { plan: props.offerId, locale: props.locale });
    const outcome = await startCheckout(props.offerId, props.locale);
    if (outcome.kind === "error") {
      setState(outcome.reason);
      return;
    }
    // Leave the page: the button stays "loading" until the browser is gone.
    window.location.assign(outcome.url);
  }

  const message =
    state === "loading"
      ? props.redirectingLabel
      : state === "idle"
        ? ""
        : props.errors[state];
  const messageId = `offer-msg-${props.offerId}`;

  return (
    <div>
      <button
        type="button"
        onClick={choose}
        disabled={state === "loading"}
        aria-describedby={message ? messageId : undefined}
        className={`${props.highlighted ? button.primary : button.secondary} w-full`}
      >
        {props.label}
      </button>
      <p
        id={messageId}
        role="status"
        className="mt-2 min-h-5 text-sm text-muted-foreground"
      >
        {message}{" "}
        {state === "alreadySubscribed" ? (
          <Link
            href={props.accountHref}
            className="font-medium underline underline-offset-4"
          >
            {props.accountLabel}
          </Link>
        ) : null}
      </p>
    </div>
  );
}
