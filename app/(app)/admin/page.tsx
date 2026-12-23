"use client";

import { useMutation, useQuery } from "convex/react";
import { LoanList } from "@/components/LoanList";
import { useAction } from "@/components/useAction";
import { api } from "@/convex/_generated/api";

export default function AdminPage() {
  const me = useQuery(api.users.me);
  if (me === undefined) return <p className="muted">Loading…</p>;
  // Convenience only: each admin query and mutation enforces the role itself.
  if (me?.role !== "admin") return <p>This page is for admins.</p>;
  return <AdminDashboard />;
}

function AdminDashboard() {
  const users = useQuery(api.users.list);
  const loans = useQuery(api.loans.all);
  const failures = useQuery(api.admin.failures);
  const setTrusted = useMutation(api.users.setTrusted);
  const retry = useMutation(api.admin.retryEvent);
  const { run, error } = useAction();

  return (
    <>
      <h1>Admin</h1>
      {error && <p className="error" role="alert">{error}</p>}

      <h2>Automation failures</h2>
      {failures && failures.events.length + failures.workflowErrors.length === 0 && (
        <p className="muted">No failures recorded.</p>
      )}
      <ul className="stack">
        {failures?.events.map((event) => (
          <li className="card" key={event._id}>
            <strong>Undelivered: {event.type.replaceAll("_", " ")}</strong>
            <span className="muted">
              {event.attempts} attempts · {event.error}
            </span>
            <div className="row">
              <button onClick={() => run(() => retry({ eventId: event._id }))}>Retry</button>
            </div>
          </li>
        ))}
        {failures?.workflowErrors.map((entry) => (
          <li className="card" key={entry._id}>
            <strong>{entry.workflow}</strong>
            <span className="muted">
              {new Date(entry.at).toLocaleString()} · {entry.node}
            </span>
            <span>{entry.message}</span>
          </li>
        ))}
      </ul>

      <h2>Members</h2>
      <ul className="stack">
        {users?.map((user) => (
          <li className="card row" key={user._id}>
            <strong>{user.name}</strong>
            <span className="muted">
              {user.email} · {user.role}
            </span>
            <span className="spacer" />
            <label className="row">
              <input
                type="checkbox"
                checked={user.trustedLender}
                onChange={(e) => run(() => setTrusted({ userId: user._id, trusted: e.target.checked }))}
              />
              Trusted Lender
            </label>
          </li>
        ))}
      </ul>

      <h2>All loans</h2>
      <LoanList loans={loans} perspective="admin" empty="No loans yet." />
    </>
  );
}
