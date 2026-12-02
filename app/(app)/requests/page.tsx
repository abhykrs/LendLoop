"use client";

import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoanCard, LoanSection } from "@/components/LoanCard";
import { Button, EmptyState, Loading, PageHeader, useRun } from "@/components/ui";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests);
  const cancel = useMutation(api.loans.cancel);
  const { run, busy } = useRun();

  return (
    <>
      <PageHeader title="My requests" subtitle="Tools you've asked to borrow." />
      {loans === undefined ? (
        <Loading />
      ) : loans.length === 0 ? (
        <EmptyState title="No requests yet">
          <Link href="/tools" className="font-medium text-brand underline">
            Browse tools
          </Link>{" "}
          to find something to borrow.
        </EmptyState>
      ) : (
        <>
          <LoanSection
            title="Borrowing now"
            loans={loans.filter((l) => l.status === "approved")}
            render={(l) => <LoanCard key={l._id} loan={l} />}
          />
          <LoanSection
            title="Waiting for the lender"
            loans={loans.filter((l) => l.status === "requested")}
            render={(l) => (
              <LoanCard
                key={l._id}
                loan={l}
                actions={
                  <Button
                    variant="secondary"
                    size="sm"
                    busy={busy === l._id}
                    onClick={() => {
                      if (!confirm(`Withdraw your request for the ${l.tool.name}?`)) return;
                      void run(l._id, () => cancel({ loanId: l._id }), "Request withdrawn");
                    }}
                  >
                    Cancel request
                  </Button>
                }
              />
            )}
          />
          <LoanSection
            title="History"
            loans={loans.filter((l) => l.status === "declined" || l.status === "returned" || l.status === "cancelled")}
            render={(l) => <LoanCard key={l._id} loan={l} />}
          />
        </>
      )}
    </>
  );
}
