"use client";

import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAction } from "./useAction";

/** The browser's local date. The server re-validates in its own timezone. */
function localToday() {
  return new Date().toLocaleDateString("en-CA");
}

export function RequestForm({ toolId }: { toolId: Id<"tools"> }) {
  const request = useMutation(api.loans.request);
  const { run, error, pending } = useAction();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [start, setStart] = useState(localToday);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const ok = await run(() =>
      request({
        toolId,
        startDate: String(data.get("start")),
        endDate: String(data.get("end")),
      }),
    );
    if (ok) {
      setSent(true);
      setOpen(false);
    }
  }

  if (!open) {
    return (
      <div className="row">
        <button onClick={() => { setOpen(true); setSent(false); }}>Request to borrow</button>
        {sent && <span className="muted" role="status">Request sent.</span>}
      </div>
    );
  }

  return (
    <form className="form" onSubmit={submit}>
      <div className="row">
        <label>
          From
          <input type="date" name="start" required min={localToday()} value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          To
          <input type="date" name="end" required min={start} />
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button className="primary" disabled={pending}>Send request</button>
        <button type="button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
