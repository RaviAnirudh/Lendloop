"use client";

import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";

const LINKS = [
  ["/board", "All tools"],
  ["/listings", "My listings"],
  ["/requests", "My requests"],
  ["/incoming", "Incoming requests"],
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const store = useMutation(api.users.store);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [failed, setFailed] = useState(false);

  // Sync the profile once Convex has verified the Clerk token.
  useEffect(() => {
    if (isAuthenticated) store().catch(() => setFailed(true));
  }, [isAuthenticated, store]);

  const links =
    me?.role === "admin" ? [...LINKS, ["/admin", "Admin"] as const] : LINKS;

  let content = children;
  if (!isLoading && !isAuthenticated) {
    content = (
      <p className="error">
        Signed in with Clerk, but Convex rejected the token. Check the Clerk
        Convex integration and CLERK_JWT_ISSUER_DOMAIN (see the README).
      </p>
    );
  } else if (failed) {
    content = <p className="error">Couldn&apos;t load your profile. Reload to retry.</p>;
  } else if (!me) {
    content = <p className="muted">Loading…</p>;
  }

  return (
    <div className="page">
      <nav className="nav">
        <Link href="/" className="brand">
          LendLoop
        </Link>
        {links.map(([href, label]) => (
          <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>
            {label}
          </Link>
        ))}
        <span className="spacer" />
        <UserButton />
      </nav>
      <main>{content}</main>
    </div>
  );
}
