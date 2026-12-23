"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { useAction } from "./useAction";

export type Loan = FunctionReturnType<typeof api.loans.mine>[number];

/** Which buttons to show. Convex re-checks every one of them. */
export type Perspective = "borrower" | "owner" | "admin";

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function ago(at: number) {
  const minutes = Math.round((at - Date.now()) / 60_000);
  if (minutes > -60) return relative.format(Math.min(minutes, 0), "minute");
  if (minutes > -1440) return relative.format(Math.round(minutes / 60), "hour");
  return relative.format(Math.round(minutes / 1440), "day");
}

function LoanRow({ loan, perspective }: { loan: Loan; perspective: Perspective }) {
  const decide = useMutation(api.loans.decide);
  const cancel = useMutation(api.loans.cancel);
  const markReturned = useMutation(api.loans.markReturned);
  const { run, error, pending } = useAction();
  const loanId = loan._id;

  const who =
    perspective === "borrower"
      ? `from ${loan.ownerName}`
      : perspective === "owner"
        ? `to ${loan.borrowerName}`
        : `${loan.ownerName} → ${loan.borrowerName}`;

  const canCancel =
    perspective === "borrower" &&
    (loan.status === "requested" || (loan.status === "approved" && !loan.started));

  return (
    <li className="card">
      <div className="row">
        <strong>{loan.toolName}</strong>
        <span className="muted">{who}</span>
        <span className="spacer" />
        <span className={`badge ${loan.overdue ? "bad" : ""}`}>
          {loan.overdue ? "overdue" : loan.status}
        </span>
      </div>
      <span>
        {loan.startDate} to {loan.endDate}
      </span>
      {loan.activity.map((entry, index) => (
        <span className="muted small" key={index}>
          {entry.label} {ago(entry.at)}
        </span>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        {perspective === "owner" && loan.status === "requested" && (
          <>
            <button className="primary" disabled={pending} onClick={() => run(() => decide({ loanId, approve: true }))}>
              Approve
            </button>
            <button disabled={pending} onClick={() => run(() => decide({ loanId, approve: false }))}>
              Decline
            </button>
          </>
        )}
        {perspective === "owner" && loan.status === "approved" && loan.started && (
          <button className="primary" disabled={pending} onClick={() => run(() => markReturned({ loanId }))}>
            Mark returned
          </button>
        )}
        {canCancel && (
          <button disabled={pending} onClick={() => run(() => cancel({ loanId }))}>
            Cancel
          </button>
        )}
      </div>
    </li>
  );
}

export function LoanList({
  loans,
  perspective,
  empty,
}: {
  loans: Loan[] | undefined;
  perspective: Perspective;
  empty: string;
}) {
  if (loans === undefined) return <p className="muted">Loading…</p>;
  if (loans.length === 0) return <p className="muted">{empty}</p>;
  return (
    <ul className="stack">
      {loans.map((loan) => (
        <LoanRow key={loan._id} loan={loan} perspective={perspective} />
      ))}
    </ul>
  );
}
