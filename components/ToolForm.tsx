"use client";

import type { FormEvent } from "react";
import { CATEGORIES, CONDITIONS, LIMITS, type Category, type Condition } from "@/shared/constants";
import { useAction } from "./useAction";

export type ToolInput = {
  name: string;
  category: Category;
  condition: Condition;
  description: string;
};

export function ToolForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: ToolInput;
  submitLabel: string;
  onSubmit: (tool: ToolInput) => Promise<unknown>;
  onCancel?: () => void;
}) {
  const { run, error, pending } = useAction();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as ToolInput;
    if ((await run(() => onSubmit(data))) && !initial) form.reset();
  }

  return (
    <form className="card form" onSubmit={submit}>
      <label>
        Name
        <input name="name" required maxLength={LIMITS.nameLength} defaultValue={initial?.name} />
      </label>
      <label>
        Category
        <select name="category" defaultValue={initial?.category}>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Condition
        <select name="condition" defaultValue={initial?.condition ?? "good"}>
          {CONDITIONS.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Short description
        <textarea
          name="description"
          required
          maxLength={LIMITS.descriptionLength}
          defaultValue={initial?.description}
        />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button className="primary" disabled={pending}>{submitLabel}</button>
        {onCancel && (
          <button type="button" onClick={onCancel}>Cancel</button>
        )}
      </div>
    </form>
  );
}
