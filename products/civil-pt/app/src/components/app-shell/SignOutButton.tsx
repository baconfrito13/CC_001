"use client";

import { useState } from "react";
import { button } from "@/components/ui";

/** Ends the session on the server, then goes to the sign-in page (a full load clears the UI). */
export function SignOutButton({
  label,
  pendingLabel,
  redirectTo,
}: {
  label: string;
  pendingLabel: string;
  redirectTo: string;
}) {
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    await fetch("/api/auth/signout", { method: "POST" }).catch(() => undefined);
    window.location.assign(redirectTo);
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={pending}
      className={button.secondary}
    >
      {pending ? pendingLabel : label}
    </button>
  );
}
