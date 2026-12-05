"use client";

import { ReactNode } from "react";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useAuth } from "@clerk/nextjs";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL ?? "";

// Constructing the client at module scope (not inside the component) means
// it's created once per browser tab, not re-created on every render.
const convex = new ConvexReactClient(convexUrl);

/**
 * Bridges Clerk's auth state into Convex so `ctx.auth.getUserIdentity()`
 * inside Convex functions reflects the signed-in Clerk user. This is what
 * lets convex/lib/auth.ts's requireUser/requireAdmin work.
 */
export function ConvexClientProvider({ children }: { children: ReactNode }) {
  return (
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      {children}
    </ConvexProviderWithClerk>
  );
}
