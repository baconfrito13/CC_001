"use client";

import Link from "next/link";
import { useState } from "react";
import { button, input } from "@/components/ui";
import type { AccountCopy } from "@/content/app/account";
import { fill } from "@/lib/format";
import { localizedPath } from "@/lib/locale-path";

/**
 * "Apagar a conta" (US-15 criterion 2): the person types the account's email, the server checks
 * it again, and on success the page says so (the session is already gone) instead of redirecting,
 * so the confirmation is read before anything else happens.
 */
export function DeleteAccount({
  locale,
  email,
  copy,
}: {
  locale: string;
  email: string;
  copy: AccountCopy["data"]["erase"];
}) {
  const [typed, setTyped] = useState("");
  const [state, setState] = useState<
    | "idle"
    | "loading"
    | "done"
    | "mismatch"
    | "rateLimited"
    | "frozen"
    | "provider"
    | "error"
  >("idle");

  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  async function erase() {
    setState("loading");
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale, confirmEmail: typed.trim() }),
      });
      if (response.ok) {
        setState("done");
        return;
      }
      if (response.status === 422) setState("mismatch");
      else if (response.status === 429) setState("rateLimited");
      else if (response.status === 409) setState("frozen");
      else if (response.status === 503) setState("provider");
      else setState("error");
    } catch {
      setState("error");
    }
  }

  if (state === "done") {
    return (
      <div role="status" data-testid="account-deleted" className="space-y-4">
        <p className="font-medium">{fill(copy.done, { email })}</p>
        <p>
          <Link href={localizedPath(locale, "/")} className={button.primary}>
            {copy.home}
          </Link>
        </p>
      </div>
    );
  }

  const message =
    state === "mismatch"
      ? copy.errors.mismatch
      : state === "rateLimited"
        ? copy.errors.rateLimited
        : state === "frozen"
          ? copy.errors.frozen
          : state === "provider"
            ? copy.errors.provider
            : state === "error"
              ? copy.errors.generic
              : "";

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (matches && state !== "loading") void erase();
      }}
    >
      <p>{copy.text}</p>
      <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
        {copy.consequences.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div>
        <label htmlFor="confirm-email" className="block text-sm font-medium">
          {fill(copy.confirmLabel, { email })}
        </label>
        <input
          id="confirm-email"
          name="confirmEmail"
          type="email"
          autoComplete="off"
          spellCheck={false}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          aria-describedby="confirm-hint"
          className={`${input} mt-1 max-w-md`}
        />
        <p id="confirm-hint" className="mt-1 text-sm text-muted-foreground">
          {copy.confirmHint}
        </p>
      </div>
      <button
        type="submit"
        disabled={!matches || state === "loading"}
        className="inline-flex min-h-11 items-center justify-center rounded-lg border-2 border-red-800 bg-card px-5 py-2.5 text-sm font-semibold text-red-800 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-70 dark:border-red-300 dark:text-red-300 dark:hover:bg-red-950"
        data-testid="erase-account"
      >
        {state === "loading" ? copy.working : copy.button}
      </button>
      <p
        role="alert"
        data-testid="erase-error"
        className="min-h-5 text-sm font-medium text-red-800 dark:text-red-300"
      >
        {message}
      </p>
    </form>
  );
}
