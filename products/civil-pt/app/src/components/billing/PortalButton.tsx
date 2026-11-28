"use client";

import { useState } from "react";
import { button } from "../ui";

/**
 * "Gerir subscrição": opens the customer portal (card, invoices, cancel) in the same window and
 * says so when it cannot.
 */
export function PortalButton(props: {
  locale: string;
  label: string;
  busyLabel: string;
  errorMessage: string;
}) {
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  async function open() {
    setState("loading");
    try {
      const response = await fetch("/api/billing/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale: props.locale }),
      });
      const body = (await response.json().catch(() => ({}))) as { url?: unknown };
      if (!response.ok || typeof body.url !== "string") throw new Error("portal");
      window.location.assign(body.url);
    } catch {
      setState("error");
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={open}
        disabled={state === "loading"}
        className={button.secondary}
      >
        {state === "loading" ? props.busyLabel : props.label}
      </button>
      <p
        role="status"
        className="mt-2 min-h-5 text-sm font-medium text-red-800 dark:text-red-300"
      >
        {state === "error" ? props.errorMessage : ""}
      </p>
    </div>
  );
}
