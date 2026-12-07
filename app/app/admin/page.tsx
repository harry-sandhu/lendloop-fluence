"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { formatDate, STATUS_COLORS, STATUS_LABELS } from "@/lib/format";

/**
 * Admin-only page. The links to get here are hidden in the UI for non-admins
 * (see components/Nav.tsx), but that's just convenience — every query/
 * mutation this page calls (users.listAll, users.setTrustedLender,
 * loans.allLoans, tools.remove) independently enforces `requireAdmin` in
 * Convex, so a non-admin hitting this URL directly gets a clean error from
 * every call, not a data leak.
 */
export default function AdminPage() {
  const me = useQuery(api.users.me);
  const users = useQuery(api.users.listAll);
  const loans = useQuery(api.loans.allLoans);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const allTools = useQuery(api.tools.list, {});
  const removeTool = useMutation(api.tools.remove);
  const [error, setError] = useState<string | null>(null);

  if (me !== undefined && me?.role !== "admin") {
    return (
      <div className="card">
        <p className="text-sm text-red-600">
          Admin access required. (This page would also be rejected by Convex
          even if you forced your way here.)
        </p>
      </div>
    );
  }

  async function toggleTrusted(userId: Id<"users">, trusted: boolean) {
    setError(null);
    try {
      await setTrusted({ userId, trusted: !trusted });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update.");
    }
  }

  async function onRemoveTool(toolId: Id<"tools">) {
    setError(null);
    if (!confirm("Remove this listing? (admin override)")) return;
    try {
      await removeTool({ toolId });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove listing.");
    }
  }

  return (
    <div className="space-y-10">
      <div>
        <h1 className="mb-6 text-2xl font-semibold text-brand-900">Admin</h1>
        {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      </div>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-brand-500">
          Neighbors
        </h2>
        <div className="space-y-2">
          {users?.map((u) => (
            <div key={u._id} className="card flex items-center justify-between">
              <div>
                <p className="font-medium text-brand-900">{u.name}</p>
                <p className="text-xs text-brand-500">
                  {u.email} · {u.role}
                </p>
              </div>
              <button
                className="btn-secondary"
                onClick={() => toggleTrusted(u._id, u.trustedLender)}
              >
                {u.trustedLender ? "Remove Trusted Lender" : "Mark Trusted Lender"}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-brand-500">
          All listings
        </h2>
        <div className="space-y-2">
          {allTools?.map((t) => (
            <div key={t._id} className="card flex items-center justify-between">
              <div>
                <p className="font-medium text-brand-900">{t.name}</p>
                <p className="text-xs text-brand-500">owned by {t.ownerName}</p>
              </div>
              <button className="btn-danger" onClick={() => onRemoveTool(t._id)}>
                Remove listing
              </button>
            </div>
          ))}
          {allTools && allTools.length === 0 && (
            <p className="text-sm text-brand-400">No listings yet.</p>
          )}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-brand-500">
          All loans
        </h2>
        <div className="space-y-2">
          {loans?.map((l) => (
            <div key={l._id} className="card flex items-center justify-between">
              <div>
                <p className="font-medium text-brand-900">{l.toolName}</p>
                <p className="text-xs text-brand-500">
                  {l.borrowerName} borrowing from {l.lenderName} ·{" "}
                  {formatDate(l.startDate)} – {formatDate(l.endDate)}
                </p>
              </div>
              <span className={`badge ${STATUS_COLORS[l.status]}`}>
                {STATUS_LABELS[l.status]}
              </span>
            </div>
          ))}
          {loans && loans.length === 0 && (
            <p className="text-sm text-brand-400">No loans yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}
