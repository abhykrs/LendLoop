"use client";

import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { ActivityList, Card, StatusBadge, TrustedBadge } from "./ui";
import { formatRange, relativeTime } from "@/lib/format";

export type LoanView = FunctionReturnType<typeof api.loans.incoming>[number];

/**
 * One loan, from the viewer's perspective. `counterparty` is whichever side
 * the server chose to include for this viewer (it nulls out the viewer).
 */
export function LoanCard({ loan, actions }: { loan: LoanView; actions?: React.ReactNode }) {
  const people = [
    loan.lender && { role: "Lender", ...loan.lender },
    loan.borrower && { role: "Borrower", ...loan.borrower },
  ].filter(Boolean) as { role: string; name: string; trustedLender: boolean; email?: string }[];

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{loan.tool.name}</h3>
            <StatusBadge status={loan.status} overdue={loan.overdue} />
          </div>
          <p className="mt-1 text-sm text-stone-700">{formatRange(loan.startDate, loan.endDate)}</p>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            {people.map((p) => (
              <span key={p.role} className="flex items-center gap-1.5">
                {p.role}: {p.name}
                {p.role === "Lender" && p.trustedLender && <TrustedBadge />}
                {p.email && (
                  <a href={`mailto:${p.email}`} className="text-brand underline">
                    {p.email}
                  </a>
                )}
              </span>
            ))}
            <span>Requested {relativeTime(loan._creationTime)}</span>
          </div>
          {loan.note && <p className="mt-2 rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-600">“{loan.note}”</p>}
        </div>
        {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
      </div>
      <ActivityList items={loan.activity} />
    </Card>
  );
}

export function LoanSection({ title, loans, empty, render }: {
  title: string;
  loans: LoanView[];
  empty?: string;
  render: (l: LoanView) => React.ReactNode;
}) {
  if (!loans.length && !empty) return null;
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">
        {title} <span className="font-normal">({loans.length})</span>
      </h2>
      {loans.length ? <div className="space-y-3">{loans.map(render)}</div> : <p className="text-sm text-muted">{empty}</p>}
    </section>
  );
}
