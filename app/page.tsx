"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { SignInButton, useUser } from "@clerk/nextjs";
import Link from "next/link";

const CATEGORY_LABELS: Record<string, string> = {
  power_tools: "Power tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  other: "Other",
};

export default function PublicHomePage() {
  // Public, read-only query — returns only name/category/availability, no
  // owner details. See convex/tools.ts `publicList`.
  const tools = useQuery(api.tools.publicList);
  const { isSignedIn } = useUser();

  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <header className="mb-12 text-center">
        <h1 className="text-4xl font-bold tracking-tight text-brand-800">LendLoop</h1>
        <p className="mt-3 text-lg text-brand-600">
          Borrow what you need. Lend what you don&apos;t.
        </p>
        <div className="mt-8">
          {!isSignedIn && (
            <SignInButton mode="modal">
              <button className="btn-primary px-6 py-3 text-base">
                Sign in to lend or borrow
              </button>
            </SignInButton>
          )}
          {isSignedIn && (
            <Link href="/app" className="btn-primary px-6 py-3 text-base">
              Go to your dashboard
            </Link>
          )}
        </div>
      </header>

      <section>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-brand-500">
          Tools available in the neighborhood
        </h2>
        {tools === undefined && (
          <p className="text-sm text-brand-400">Loading...</p>
        )}
        {tools && tools.length === 0 && (
          <p className="text-sm text-brand-400">
            No tools listed yet — sign in to be the first to lend one.
          </p>
        )}
        <ul className="grid gap-3 sm:grid-cols-2">
          {tools?.map((tool, i) => (
            <li key={i} className="card flex items-center justify-between">
              <div>
                <p className="font-medium text-brand-900">{tool.name}</p>
                <p className="text-xs text-brand-500">
                  {CATEGORY_LABELS[tool.category] ?? tool.category}
                </p>
              </div>
              <span
                className={`badge ${
                  tool.availability === "available"
                    ? "bg-brand-100 text-brand-700"
                    : "bg-amber-100 text-amber-700"
                }`}
              >
                {tool.availability === "available" ? "Available" : "On loan"}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
