"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@/lib/format";

export default function ListToolPage() {
  const createTool = useMutation(api.tools.create);
  const router = useRouter();

  const [name, setName] = useState("");
  const [category, setCategory] = useState<keyof typeof CATEGORY_LABELS>("power_tools");
  const [condition, setCondition] = useState<keyof typeof CONDITION_LABELS>("good");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await createTool({ name, category, condition, description });
      router.push("/app/my-listings");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create listing.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-lg">
      <h1 className="mb-6 text-2xl font-semibold text-brand-900">List a tool</h1>
      <form onSubmit={submit} className="card space-y-4">
        <div>
          <label className="mb-1 block text-sm font-medium text-brand-700">Name</label>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Cordless drill"
            required
            maxLength={120}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-brand-700">Category</label>
            <select
              className="input"
              value={category}
              onChange={(e) => setCategory(e.target.value as keyof typeof CATEGORY_LABELS)}
            >
              {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-brand-700">Condition</label>
            <select
              className="input"
              value={condition}
              onChange={(e) => setCondition(e.target.value as keyof typeof CONDITION_LABELS)}
            >
              {Object.entries(CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-brand-700">Description</label>
          <textarea
            className="input"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Anything a borrower should know — accessories included, quirks, etc."
            maxLength={2000}
          />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary" type="submit" disabled={submitting}>
          {submitting ? "Listing..." : "List this tool"}
        </button>
      </form>
    </div>
  );
}
