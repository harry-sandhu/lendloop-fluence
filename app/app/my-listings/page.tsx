"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@/lib/format";

export default function MyListingsPage() {
  const listings = useQuery(api.tools.myListings);
  const removeTool = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<Id<"tools"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onDelete(toolId: Id<"tools">) {
    setError(null);
    if (!confirm("Remove this listing?")) return;
    try {
      await removeTool({ toolId });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove listing.");
    }
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold text-brand-900">My listings</h1>
      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      {listings === undefined && <p className="text-sm text-brand-400">Loading...</p>}
      {listings && listings.length === 0 && (
        <p className="text-sm text-brand-400">
          You haven&apos;t listed any tools yet.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {listings?.map((tool) =>
          editing === tool._id ? (
            <EditToolCard key={tool._id} tool={tool} onDone={() => setEditing(null)} />
          ) : (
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
              <div className="mt-3 flex gap-2">
                <button className="btn-secondary" onClick={() => setEditing(tool._id)}>
                  Edit
                </button>
                <button className="btn-danger" onClick={() => onDelete(tool._id)}>
                  Delete
                </button>
              </div>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function EditToolCard({
  tool,
  onDone,
}: {
  tool: Doc<"tools">;
  onDone: () => void;
}) {
  const updateTool = useMutation(api.tools.update);
  const [name, setName] = useState(tool.name);
  const [category, setCategory] = useState(tool.category);
  const [condition, setCondition] = useState(tool.condition);
  const [description, setDescription] = useState(tool.description);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function save() {
    setError(null);
    setSubmitting(true);
    try {
      await updateTool({ toolId: tool._id, name, category, condition, description });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card space-y-2">
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="grid grid-cols-2 gap-2">
        <select
          className="input"
          value={category}
          onChange={(e) => setCategory(e.target.value as typeof category)}
        >
          {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          className="input"
          value={condition}
          onChange={(e) => setCondition(e.target.value as typeof condition)}
        >
          {Object.entries(CONDITION_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <textarea
        className="input"
        rows={3}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" onClick={save} disabled={submitting}>
          {submitting ? "Saving..." : "Save"}
        </button>
        <button className="btn-secondary" onClick={onDone} disabled={submitting}>
          Cancel
        </button>
      </div>
    </div>
  );
}
