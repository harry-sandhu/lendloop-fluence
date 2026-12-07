import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { ConvexClientProvider } from "./ConvexClientProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "LendLoop — Borrow what you need. Lend what you don't.",
  description:
    "A neighborhood tool-lending board. List tools, borrow from neighbors, get automated reminders.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ClerkProvider afterSignOutUrl="/">
      <ConvexClientProvider>
        <html lang="en">
          <body className="min-h-screen text-brand-900">{children}</body>
        </html>
      </ConvexClientProvider>
    </ClerkProvider>
  );
}
