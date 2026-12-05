import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Everything under /app/* requires sign-in. The public landing page ("/"),
// sign-in/sign-up pages, and Convex's own HTTP actions (which live on
// Convex's domain, not this app's) are left open.
const isProtectedRoute = createRouteMatcher(["/app(.*)"]);

export default clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req)) {
    await auth.protect();
  }
});

export const config = {
  matcher: ["/((?!_next|.*\\..*).*)"],
};
