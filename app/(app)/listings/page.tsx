"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { ToolCard, type Tool } from "@/components/ToolCard";
import { ToolForm } from "@/components/ToolForm";
import { useAction } from "@/components/useAction";
import { api } from "@/convex/_generated/api";

export default function ListingsPage() {
  const tools = useQuery(api.tools.mine);
  const create = useMutation(api.tools.create);

  return (
    <>
      <h1>My listings</h1>
      {tools === undefined ? (
        <p className="muted">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="muted">You haven&apos;t listed anything yet.</p>
      ) : (
        <ul className="grid">
          {tools.map((tool) => (
            <Listing key={tool._id} tool={tool} />
          ))}
        </ul>
      )}
      <h2>List a tool</h2>
      <ToolForm submitLabel="Add listing" onSubmit={create} />
    </>
  );
}

function Listing({ tool }: { tool: Tool }) {
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const { run, error, pending } = useAction();
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <li>
        <ToolForm
          initial={tool}
          submitLabel="Save"
          onCancel={() => setEditing(false)}
          onSubmit={async (input) => {
            // Send only the editable fields.
            const { name, category, condition, description } = input;
            await update({ toolId: tool._id, name, category, condition, description });
            setEditing(false);
          }}
        />
      </li>
    );
  }

  return (
    <ToolCard tool={tool}>
      <div className="row">
        <button onClick={() => setEditing(true)}>Edit</button>
        <button
          className="danger"
          disabled={pending}
          onClick={() => {
            if (confirm(`Delete "${tool.name}"? Pending requests will be declined.`)) {
              run(() => remove({ toolId: tool._id }));
            }
          }}
        >
          Delete
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </ToolCard>
  );
}
