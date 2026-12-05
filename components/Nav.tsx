"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

const LINKS = [
  { href: "/app", label: "Browse tools" },
  { href: "/app/list-tool", label: "List a tool" },
  { href: "/app/my-listings", label: "My listings" },
  { href: "/app/my-requests", label: "My requests" },
  { href: "/app/incoming-requests", label: "Incoming requests" },
];

export function Nav() {
  const pathname = usePathname();
  const me = useQuery(api.users.me);

  return (
    <nav className="border-b border-brand-100 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-3">
        <div className="flex items-center gap-6">
          <Link href="/app" className="text-lg font-bold text-brand-800">
            LendLoop
          </Link>
          <div className="hidden gap-4 sm:flex">
            {LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`text-sm font-medium ${
                  pathname === link.href
                    ? "text-brand-700"
                    : "text-brand-500 hover:text-brand-700"
                }`}
              >
                {link.label}
              </Link>
            ))}
            {me?.role === "admin" && (
              <Link
                href="/app/admin"
                className={`text-sm font-medium ${
                  pathname === "/app/admin"
                    ? "text-brand-700"
                    : "text-brand-500 hover:text-brand-700"
                }`}
              >
                Admin
              </Link>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {me && (
            <span className="text-xs text-brand-500">
              {me.name}
              {me.trustedLender && (
                <span className="badge ml-2 bg-brand-100 text-brand-700">
                  Trusted Lender
                </span>
              )}
            </span>
          )}
          <UserButton afterSignOutUrl="/" />
        </div>
      </div>
    </nav>
  );
}
