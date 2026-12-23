"use client";

import { useQuery } from "convex/react";
import { LoanList } from "@/components/LoanList";
import { api } from "@/convex/_generated/api";

export default function IncomingPage() {
  const loans = useQuery(api.loans.incoming);
  return (
    <>
      <h1>Incoming requests</h1>
      <LoanList loans={loans} perspective="owner" empty="No one has asked to borrow your tools yet." />
    </>
  );
}
