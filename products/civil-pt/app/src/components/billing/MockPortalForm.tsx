"use client";

import { useId, useState } from "react";
import type { BillingCopy } from "@/content/app/billing";
import { button, input } from "../ui";

type Reason = keyof BillingCopy["mock"]["portal"]["reasons"];

/**
 * The cancellation of the test-mode customer portal: two clicks (US-08 criterion 13), the second
 * after choosing why. The customer's reason travels as Stripe's fixed feedback codes.
 */
export function MockPortalForm(props: {
  customerId: string;
  copy: BillingCopy["mock"]["portal"];
  backHref: string;
  alreadyCanceling: boolean;
}) {
  const { copy } = props;
  const id = useId();
  const [step, setStep] = useState<"idle" | "confirm" | "working" | "done" | "error">(
    props.alreadyCanceling ? "done" : "idle",
  );
  const [reason, setReason] = useState<Reason>("unused");

  async function confirm() {
    setStep("working");
    try {
      const response = await fetch("/api/dev/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "portal_cancel",
          customer: props.customerId,
          feedback: reason,
        }),
      });
      setStep(response.ok ? "done" : "error");
    } catch {
      setStep("error");
    }
  }

  return (
    <div className="space-y-5">
      {step === "idle" ? (
        <button
          type="button"
          onClick={() => setStep("confirm")}
          className={button.secondary}
        >
          {copy.cancel}
        </button>
      ) : null}
      {step === "confirm" || step === "working" || step === "error" ? (
        <div className="space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground">
          <div>
            <label htmlFor={`${id}-reason`} className="mb-1 block text-sm font-medium">
              {copy.reasonLabel}
            </label>
            <select
              id={`${id}-reason`}
              value={reason}
              onChange={(event) => setReason(event.target.value as Reason)}
              className={input}
            >
              {(Object.keys(copy.reasons) as Reason[]).map((key) => (
                <option key={key} value={key}>
                  {copy.reasons[key]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={confirm}
              disabled={step === "working"}
              className={button.primary}
            >
              {step === "working" ? copy.cancelling : copy.confirm}
            </button>
            <button
              type="button"
              onClick={() => setStep("idle")}
              className={button.secondary}
            >
              {copy.keep}
            </button>
          </div>
        </div>
      ) : null}
      <p role="status" data-testid="mock-portal-message" className="min-h-5 font-medium">
        {step === "done" ? copy.scheduled : ""}
      </p>
      <p>
        <a href={props.backHref} className="font-medium underline underline-offset-4">
          {copy.back}
        </a>
      </p>
    </div>
  );
}
