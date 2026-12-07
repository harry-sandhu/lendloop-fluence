"use client";

import { ReactNode, useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Gates everything under the authenticated layout behind the `users` row
 * actually existing for this Clerk identity, calling `ensureCurrentUser` as
 * a fallback if the Clerk webhook (convex/http.ts `/clerk/webhook`) hasn't
 * synced yet — e.g. during local dev before the webhook endpoint is
 * registered in the Clerk dashboard.
 *
 * This can't be a fire-and-forget sibling component: pages under /app call
 * queries that throw via `requireUser` when the row is missing, and an
 * uncaught throw during render stops the whole route tree from committing
 * — including this component's own effects — so the provisioning mutation
 * would never even get a chance to run. Gating children on `me` fixes that:
 * nothing that depends on the user row renders until it exists.
 */
export function EnsureUser({ children }: { children: ReactNode }) {
  const me = useQuery(api.users.me);
  const ensure = useMutation(api.users.ensureCurrentUser);
  const retryTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (me !== null) return;

    let cancelled = false;
    // Right after sign-in, `me` can briefly return null not because the
    // `users` row is missing but because Convex's websocket hasn't
    // finished attaching the Clerk auth token yet — `ensureCurrentUser`
    // then throws "Sign in required" even though the user really is
    // signed in. Retry with backoff instead of giving up after one try;
    // once the row is created, `me` flips away from null and this stops.
    const attempt = (delayMs: number) => {
      ensure().catch(() => {
        if (!cancelled) {
          retryTimer.current = setTimeout(() => attempt(Math.min(delayMs * 2, 4000)), delayMs);
        }
      });
    };
    attempt(300);

    return () => {
      cancelled = true;
      clearTimeout(retryTimer.current);
    };
  }, [me, ensure]);

  if (me === undefined) {
    return <p className="p-8 text-sm text-brand-400">Loading...</p>;
  }
  if (me === null) {
    return (
      <p className="p-8 text-sm text-brand-400">Setting up your account...</p>
    );
  }
  return <>{children}</>;
}
