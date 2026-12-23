"use client";

import { useQuery } from "convex/react";
import { LoanList } from "@/components/LoanList";
import { api } from "@/convex/_generated/api";

export default function RequestsPage() {
  const loans = useQuery(api.loans.mine);
  return (
    <>
      <h1>My requests</h1>
      <LoanList loans={loans} perspective="borrower" empty="You haven't asked to borrow anything yet." />
    </>
  );
}
