"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { button, input } from "@/components/ui";
import type { ProjectsCopy } from "@/content/app/projects";

/** New project (US-02): a name, then straight into the project to upload its first plan. */
export function CreateProjectForm({
  copy,
  projectHref,
}: {
  copy: ProjectsCopy["list"];
  /** `/pt/app/projetos`: the new project opens at `<this>/<id>`. */
  projectHref: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 120) {
      setError(copy.nameRequired);
      return;
    }
    setError(null);
    setPending(true);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const body = (await response.json().catch(() => null)) as { id?: string } | null;
      if (response.ok && body?.id) {
        router.push(`${projectHref}/${body.id}`);
        return;
      }
      setError(
        response.status === 429
          ? copy.tooMany
          : response.status === 400
            ? copy.nameRequired
            : copy.createError,
      );
    } catch {
      setError(copy.createError);
    }
    setPending(false);
  }

  return (
    <form onSubmit={create} noValidate className="space-y-3">
      <h2 className="font-display text-xl font-semibold">{copy.newTitle}</h2>
      <div>
        <label htmlFor="project-name" className="mb-1 block text-sm font-medium">
          {copy.nameLabel}
        </label>
        <input
          id="project-name"
          name="name"
          type="text"
          maxLength={200}
          autoComplete="off"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={copy.namePlaceholder}
          aria-invalid={error === copy.nameRequired}
          aria-describedby={error ? "project-name-error" : undefined}
          className={input}
        />
      </div>
      <div
        id="project-name-error"
        role="alert"
        className={
          error ? "text-sm font-medium text-red-800 dark:text-red-300" : "sr-only"
        }
      >
        {error}
      </div>
      <button type="submit" disabled={pending} className={button.primary}>
        {pending ? copy.creating : copy.create}
      </button>
    </form>
  );
}
