"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { formatDate, STATUS_LABELS, timeAgo } from "@/lib/format";

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-amber-100 text-amber-700",
  approved: "bg-brand-100 text-brand-700",
  declined: "bg-red-100 text-red-700",
  returned: "bg-gray-100 text-gray-700",
  cancelled: "bg-gray-100 text-gray-500",
};

export default function MyRequestsPage() {
  const requests = useQuery(api.loans.myRequests);
  const cancelLoan = useMutation(api.loans.cancel);
  const markReturned = useMutation(api.loans.markReturned);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Id<"loans"> | null>(null);

  async function onCancel(loanId: Id<"loans">) {
    setError(null);
    setPending(loanId);
    try {
      await cancelLoan({ loanId });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel.");
    } finally {
      setPending(null);
    }
  }

  async function onReturn(loanId: Id<"loans">) {
    setError(null);
    setPending(loanId);
    try {
      await markReturned({ loanId });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not mark returned.");
    } finally {
      setPending(null);
    }
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold text-brand-900">My requests</h1>
      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      {requests === undefined && <p className="text-sm text-brand-400">Loading...</p>}
      {requests && requests.length === 0 && (
        <p className="text-sm text-brand-400">You haven&apos;t requested to borrow anything yet.</p>
      )}
      <div className="space-y-3">
        {requests?.map((r) => (
          <div key={r._id} className="card flex items-center justify-between">
            <div>
              <p className="font-medium text-brand-900">{r.toolName}</p>
              <p className="text-xs text-brand-500">
                from {r.lenderName} · {formatDate(r.startDate)} – {formatDate(r.endDate)}
              </p>
              {r.lastReminderAt && (
                <p className="mt-1 text-xs text-amber-600">
                  Reminder {r.lastReminderStatus === "failed" ? "attempt failed" : "sent"}{" "}
                  {timeAgo(r.lastReminderAt)}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className={`badge ${STATUS_COLORS[r.status]}`}>
                {STATUS_LABELS[r.status]}
              </span>
              {r.status === "pending" && (
                <button
                  className="btn-secondary"
                  disabled={pending === r._id}
                  onClick={() => onCancel(r._id)}
                >
                  Cancel
                </button>
              )}
              {r.status === "approved" && (
                <button
                  className="btn-secondary"
                  disabled={pending === r._id}
                  onClick={() => onReturn(r._id)}
                >
                  Mark returned
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
