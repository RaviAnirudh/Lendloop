"use client";

import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";
import type { api } from "@/convex/_generated/api";

export type Tool = FunctionReturnType<typeof api.tools.list>[number];

export function ToolCard({ tool, children }: { tool: Tool; children?: ReactNode }) {
  return (
    <li className="card">
      <div className="row">
        <strong>{tool.name}</strong>
        <span className="spacer" />
        {tool.available ? (
          <span className="badge ok">Available</span>
        ) : (
          <span className={`badge ${tool.overdue ? "bad" : "warn"}`}>
            {tool.overdue ? "Overdue" : `On loan until ${tool.dueBack}`}
          </span>
        )}
      </div>
      <span className="muted">
        {tool.category} · {tool.condition}
      </span>
      <p>{tool.description}</p>
      <span className="muted">
        {tool.mine ? "Your listing" : `Lent by ${tool.ownerName}`}
        {tool.ownerTrusted && <span className="badge trusted">Trusted Lender</span>}
      </span>
      {tool.nextBooking && (
        <span className="muted">
          Booked {tool.nextBooking.startDate} to {tool.nextBooking.endDate}
        </span>
      )}
      {children}
    </li>
  );
}
