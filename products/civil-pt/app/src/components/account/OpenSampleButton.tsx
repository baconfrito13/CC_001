"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { button } from "@/components/ui";
import type { AccountCopy } from "@/content/app/account";
import { localizedPath } from "@/lib/locale-path";

/**
 * "Abrir projeto de exemplo" (US-11): asks the server for the sample project and goes to it. The
 * server answers the same project if the account already has it, so a second click never makes a
 * second copy.
 */
export function OpenSampleButton({
  locale,
  copy,
}: {
  locale: string;
  copy: AccountCopy["sample"];
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "loading" | "error" | "rateLimited">(
    "idle",
  );

  async function open() {
    setState("loading");
    try {
      const response = await fetch("/api/account/sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale }),
      });
      if (response.status === 429) {
        setState("rateLimited");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { projectId?: unknown };
      if (!response.ok || typeof body.projectId !== "string") throw new Error("sample");
      router.push(localizedPath(locale, `/app/projetos/${body.projectId}`));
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
        data-testid="open-sample"
      >
        {state === "loading" ? copy.opening : copy.open}
      </button>
      <p
        role="status"
        className="mt-2 min-h-5 text-sm font-medium text-red-800 dark:text-red-300"
      >
        {state === "error"
          ? copy.errors.generic
          : state === "rateLimited"
            ? copy.errors.rateLimited
            : ""}
      </p>
    </div>
  );
}
