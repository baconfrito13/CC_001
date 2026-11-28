"use client";

import { useState } from "react";
import { button } from "@/components/ui";
import type { AccountCopy } from "@/content/app/account";

/**
 * "Exportar os meus dados" (US-15 criterion 1): asks for the JSON and hands it to the browser as a
 * download, with the file name the server chose.
 */
export function ExportDataButton({
  locale,
  copy,
}: {
  locale: string;
  copy: AccountCopy["data"]["export"];
}) {
  const [state, setState] = useState<
    "idle" | "loading" | "done" | "error" | "rateLimited"
  >("idle");

  async function download() {
    setState("loading");
    try {
      const response = await fetch("/api/account/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale }),
      });
      if (response.status === 429) {
        setState("rateLimited");
        return;
      }
      if (!response.ok) throw new Error("export");
      const blob = await response.blob();
      const name =
        /filename="([^"]+)"/.exec(
          response.headers.get("content-disposition") ?? "",
        )?.[1] ?? copy.fileName;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setState("done");
    } catch {
      setState("error");
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={download}
        disabled={state === "loading"}
        className={button.secondary}
        data-testid="export-data"
      >
        {state === "loading" ? copy.working : copy.button}
      </button>
      <p
        role="status"
        data-testid="export-status"
        className={`mt-2 min-h-5 text-sm font-medium ${
          state === "done" ? "" : "text-red-800 dark:text-red-300"
        }`}
      >
        {state === "done"
          ? copy.done
          : state === "error"
            ? copy.errors.generic
            : state === "rateLimited"
              ? copy.errors.rateLimited
              : ""}
      </p>
    </div>
  );
}
