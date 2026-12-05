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

export default function IncomingRequestsPage() {
  const requests = useQuery(api.loans.incomingRequests);
  const decide = useMutation(api.loans.decide);
  const markReturned = useMutation(api.loans.markReturned);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Id<"loans"> | null>(null);

  async function onDecide(loanId: Id<"loans">, decision: "approved" | "declined") {
    setError(null);
    setPending(loanId);
    try {
      await decide({ loanId, decision });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update request.");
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
      <h1 className="mb-6 text-2xl font-semibold text-brand-900">Incoming requests</h1>
      <p className="mb-4 text-sm text-brand-500">
        Requests to borrow tools you&apos;ve listed.
      </p>
      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      {requests === undefined && <p className="text-sm text-brand-400">Loading...</p>}
      {requests && requests.length === 0 && (
        <p className="text-sm text-brand-400">No one has requested your tools yet.</p>
      )}
      <div className="space-y-3">
        {requests?.map((r) => (
          <div key={r._id} className="card flex items-center justify-between">
            <div>
              <p className="font-medium text-brand-900">{r.toolName}</p>
              <p className="text-xs text-brand-500">
                requested by {r.borrowerName} · {formatDate(r.startDate)} –{" "}
                {formatDate(r.endDate)}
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
                <>
                  <button
                    className="btn-primary"
                    disabled={pending === r._id}
                    onClick={() => onDecide(r._id, "approved")}
                  >
                    Approve
                  </button>
                  <button
                    className="btn-secondary"
                    disabled={pending === r._id}
                    onClick={() => onDecide(r._id, "declined")}
                  >
                    Decline
                  </button>
                </>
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
