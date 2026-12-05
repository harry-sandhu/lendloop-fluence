"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  dateInputValueToMs,
} from "@/lib/format";

type Category = keyof typeof CATEGORY_LABELS;

export default function BrowseToolsPage() {
  const [category, setCategory] = useState<Category | "all">("all");
  const tools = useQuery(
    api.tools.list,
    category === "all" ? {} : { category },
  );
  const [requesting, setRequesting] = useState<Id<"tools"> | null>(null);

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-brand-900">Browse tools</h1>
        <select
          className="input w-48"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "all")}
        >
          <option value="all">All categories</option>
          {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {tools === undefined && <p className="text-sm text-brand-400">Loading...</p>}
      {tools && tools.length === 0 && (
        <p className="text-sm text-brand-400">No tools in this category yet.</p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {tools?.map((tool) => (
          <div key={tool._id} className="card">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-medium text-brand-900">{tool.name}</p>
                <p className="text-xs text-brand-500">
                  {CATEGORY_LABELS[tool.category]} · {CONDITION_LABELS[tool.condition]}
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
            </div>
            <p className="mt-2 text-sm text-brand-700">{tool.description}</p>
            <p className="mt-2 text-xs text-brand-400">
              Lent by {tool.ownerName}
              {tool.ownerTrusted && (
                <span className="badge ml-2 bg-brand-100 text-brand-700">
                  Trusted Lender
                </span>
              )}
            </p>
            <div className="mt-3">
              {requesting === tool._id ? (
                <RequestForm
                  toolId={tool._id}
                  onDone={() => setRequesting(null)}
                />
              ) : (
                <button
                  className="btn-secondary"
                  disabled={tool.availability !== "available"}
                  onClick={() => setRequesting(tool._id)}
                >
                  Request to borrow
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function RequestForm({
  toolId,
  onDone,
}: {
  toolId: Id<"tools">;
  onDone: () => void;
}) {
  const requestLoan = useMutation(api.loans.request);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const canSubmit = useMemo(() => Boolean(start && end), [start, end]);

  async function submit() {
    setError(null);
    setSubmitting(true);
    try {
      await requestLoan({
        toolId,
        startDate: dateInputValueToMs(start),
        endDate: dateInputValueToMs(end),
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-brand-100 bg-brand-50/60 p-3">
      <div className="flex gap-2">
        <input
          type="date"
          className="input"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
        <input
          type="date"
          className="input"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          className="btn-primary"
          disabled={!canSubmit || submitting}
          onClick={submit}
        >
          {submitting ? "Sending..." : "Send request"}
        </button>
        <button className="btn-secondary" onClick={onDone} disabled={submitting}>
          Cancel
        </button>
      </div>
    </div>
  );
}
