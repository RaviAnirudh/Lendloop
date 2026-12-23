"use client";

import { Show, SignInButton, SignUpButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";

export default function HomePage() {
  const tools = useQuery(api.tools.publicList);

  return (
    <main className="page">
      <header className="hero">
        <h1>LendLoop</h1>
        <p>Borrow what you need. Lend what you don&apos;t.</p>
        <Show when="signed-out">
          <div className="actions">
            <SignInButton mode="modal">
              <button className="primary">Sign in to lend or borrow</button>
            </SignInButton>
            <SignUpButton mode="modal">
              <button>Create an account</button>
            </SignUpButton>
          </div>
        </Show>
        <Show when="signed-in">
          <Link className="button primary" href="/board">
            Go to the board
          </Link>
        </Show>
      </header>

      <h2>Available now</h2>
      {tools === undefined ? (
        <p className="muted">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="muted">No tools are available yet.</p>
      ) : (
        <ul className="grid">
          {tools.map((tool, index) => (
            <li className="card" key={index}>
              <strong>{tool.name}</strong>
              <span className="muted">{tool.category}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
