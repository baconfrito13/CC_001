"use client";

import { useEffect, useRef, useState } from "react";
import { button } from "@/components/ui";
import type { MapCopy } from "@/content/app/map";
import type { MapNodeRecord } from "@/lib/data/types";
import { fill } from "@/lib/format";
import { deleteNode } from "./map-api";
import { failureText } from "./StructureEditor";

type Copy = Omit<MapCopy, "workbook">;

/**
 * "Apagar" for a chapter or an article, with a confirmation. A native modal dialog keeps the focus
 * inside, closes with Escape and gives the focus back, with no library. Deleting never loses a
 * group or its review: the groups that were in the article are free again.
 */
export function RemoveDialog({
  projectId,
  node,
  copy,
  onClose,
  onRemoved,
}: {
  projectId: string;
  node: MapNodeRecord | null;
  copy: Copy;
  onClose: () => void;
  onRemoved: (node: MapNodeRecord) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = copy.structure.remove;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    setError(null);
    if (node && !element.open) element.showModal();
    if (!node && element.open) element.close();
  }, [node]);

  async function remove() {
    if (!node) return;
    setPending(true);
    setError(null);
    const result = await deleteNode(projectId, node.id);
    setPending(false);
    if (!result.ok) {
      setError(failureText(copy.errors, result));
      return;
    }
    onRemoved(node);
  }

  const code = node ? node.code.trim() || node.title : "";
  return (
    <dialog
      ref={dialog}
      aria-labelledby="remove-title"
      aria-describedby="remove-body"
      onClose={onClose}
      data-testid="remove-dialog"
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-6 text-card-foreground backdrop:bg-black/50"
    >
      <h2 id="remove-title" className="font-display text-xl font-semibold">
        {node
          ? fill(node.kind === "chapter" ? t.chapterTitle : t.articleTitle, { code })
          : ""}
      </h2>
      <p id="remove-body" className="mt-2 text-muted-foreground">
        {node ? (node.kind === "chapter" ? t.chapterBody : t.articleBody) : ""}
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
          {t.cancel}
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          disabled={pending}
          data-testid="remove-confirm"
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-red-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-900 disabled:opacity-70"
        >
          {pending ? t.removing : t.confirm}
        </button>
      </div>
    </dialog>
  );
}
