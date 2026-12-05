"use client";

import { useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Mounted once inside the authenticated layout. Calls `ensureCurrentUser`
 * so a `users` row exists for this Clerk identity even if the Clerk
 * webhook (convex/http.ts `/clerk/webhook`) hasn't synced yet — e.g. during
 * local dev before the webhook endpoint is registered in the Clerk
 * dashboard. Safe to call repeatedly; it's a no-op once the row exists.
 */
export function EnsureUser() {
  const me = useQuery(api.users.me);
  const ensure = useMutation(api.users.ensureCurrentUser);

  useEffect(() => {
    if (me === null) {
      ensure().catch((err) => {
        // Swallow — this is best-effort provisioning, errors here shouldn't
        // crash the page. If it keeps failing the UI's "me" query will keep
        // returning null and pages will show a clear "setting up your
        // account" state instead of silently breaking.
        console.error("ensureCurrentUser failed", err);
      });
    }
  }, [me, ensure]);

  return null;
}
