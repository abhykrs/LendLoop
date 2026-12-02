"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoanCard, LoanSection } from "@/components/LoanCard";
import { Button, EmptyState, Loading, PageHeader, useRun } from "@/components/ui";

export default function IncomingPage() {
  const loans = useQuery(api.loans.incoming);
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const markReturned = useMutation(api.loans.markReturned);
  const { run, busy } = useRun();

  if (loans === undefined) return <Loading />;

  return (
    <>
      <PageHeader title="Incoming requests" subtitle="Requests to borrow your tools, and tools you currently have lent out." />
      {loans.length === 0 ? (
        <EmptyState title="No requests yet">When a neighbor asks to borrow one of your tools, it shows up here.</EmptyState>
      ) : (
        <>
          <LoanSection
            title="Needs your answer"
            loans={loans.filter((l) => l.status === "requested")}
            empty="You're all caught up."
            render={(l) => (
              <LoanCard
                key={l._id}
                loan={l}
                actions={
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      busy={busy === `d${l._id}`}
                      disabled={!!busy}
                      onClick={() => run(`d${l._id}`, () => decline({ loanId: l._id }), "Request declined")}
                    >
                      Decline
                    </Button>
                    <Button
                      size="sm"
                      busy={busy === `a${l._id}`}
                      disabled={!!busy}
                      onClick={() => run(`a${l._id}`, () => approve({ loanId: l._id }), `Approved. ${l.borrower?.name} has been notified`)}
                    >
                      Approve
                    </Button>
                  </>
                }
              />
            )}
          />
          <LoanSection
            title="Lent out"
            loans={loans.filter((l) => l.status === "approved")}
            render={(l) => (
              <LoanCard
                key={l._id}
                loan={l}
                actions={
                  <Button
                    variant="secondary"
                    size="sm"
                    busy={busy === `r${l._id}`}
                    onClick={() => run(`r${l._id}`, () => markReturned({ loanId: l._id }), "Marked as returned")}
                  >
                    Mark returned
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
