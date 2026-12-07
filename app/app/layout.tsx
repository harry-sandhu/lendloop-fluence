import { Nav } from "@/components/Nav";
import { EnsureUser } from "@/components/EnsureUser";

// Auth enforcement for everything under /app/* happens in middleware.ts
// (Clerk's auth.protect()). This layout just renders the shared nav shell;
// it does NOT itself gate access — don't rely on layout-level checks for
// security, Convex functions enforce the real rules regardless of what the
// UI shows.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-brand-50/40">
      <Nav />
      <div className="mx-auto max-w-5xl px-6 py-8">
        <EnsureUser>{children}</EnsureUser>
      </div>
    </div>
  );
}
