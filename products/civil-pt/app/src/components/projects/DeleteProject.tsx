"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { button } from "@/components/ui";
import type { ProjectsCopy } from "@/content/app/projects";
import { fill } from "@/lib/format";

/**
 * "Apagar projeto" with a confirmation (US-02 criterion 5). A native modal dialog keeps the
 * focus inside it, closes with Escape and returns the focus to the button, with no library.
 */
export function DeleteProject({
  projectId,
  projectName,
  copy,
  listHref,
}: {
  projectId: string;
  projectName: string;
  copy: ProjectsCopy["remove"];
  listHref: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}`, { method: "DELETE" });
      if (response.status === 204 || response.status === 404) {
        dialog.current?.close();
        router.push(listHref);
        router.refresh();
        return;
      }
      setError(copy.error);
    } catch {
      setError(copy.error);
    }
    setPending(false);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className={button.secondary}
      >
        {copy.button}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="delete-title"
        aria-describedby="delete-body"
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-6 text-card-foreground backdrop:bg-black/50"
      >
        <h2 id="delete-title" className="font-display text-xl font-semibold">
          {fill(copy.title, { name: projectName })}
        </h2>
        <p id="delete-body" className="mt-2 text-muted-foreground">
          {copy.body}
        </p>
        <div
          role="alert"
          className={
            error ? "mt-3 text-sm font-medium text-red-800 dark:text-red-300" : "sr-only"
          }
        >
          {error}
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className={button.secondary}
          >
            {copy.cancel}
          </button>
          <button
            type="button"
            onClick={remove}
            disabled={pending}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-red-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-900 disabled:opacity-70"
          >
            {pending ? copy.deleting : copy.confirm}
          </button>
        </div>
      </dialog>
    </>
  );
}
