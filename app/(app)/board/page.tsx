"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { RequestForm } from "@/components/RequestForm";
import { ToolCard, type Tool } from "@/components/ToolCard";
import { useAction } from "@/components/useAction";
import { api } from "@/convex/_generated/api";
import { CATEGORIES, type Category } from "@/shared/constants";

export default function BoardPage() {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.list, category ? { category } : {});
  const me = useQuery(api.users.me);

  return (
    <>
      <div className="row">
        <h1>All tools</h1>
        <span className="spacer" />
        <label className="row">
          Category
          <select value={category} onChange={(e) => setCategory(e.target.value as Category | "")}>
            <option value="">All</option>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      {tools === undefined ? (
        <p className="muted">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="muted">Nothing listed here yet.</p>
      ) : (
        <ul className="grid">
          {tools.map((tool) => (
            <ToolCard key={tool._id} tool={tool}>
              {!tool.mine && <RequestForm toolId={tool._id} />}
              {!tool.mine && me?.role === "admin" && <AdminRemove tool={tool} />}
            </ToolCard>
          ))}
        </ul>
      )}
    </>
  );
}

function AdminRemove({ tool }: { tool: Tool }) {
  const remove = useMutation(api.tools.remove);
  const { run, error, pending } = useAction();
  return (
    <>
      <button
        className="danger"
        disabled={pending}
        onClick={() => {
          if (confirm(`Remove "${tool.name}" as an admin?`)) {
            run(() => remove({ toolId: tool._id }));
          }
        }}
      >
        Remove listing (admin)
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
