"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LoanCard } from "@/components/LoanCard";
import { Badge, Button, Card, EmptyState, Loading, PageHeader, TrustedBadge, useRun } from "@/components/ui";
import { relativeTime } from "@/lib/format";

const TABS = ["Loans", "Members", "Listings", "Automation"] as const;
type Tab = (typeof TABS)[number];

export default function AdminPage() {
  const me = useQuery(api.users.me);
  const [tab, setTab] = useState<Tab>("Loans");
  const failures = useQuery(api.automation.recentFailures, me?.role === "admin" ? {} : "skip");

  // The server rejects these queries for non-admins anyway; this just avoids
  // rendering an admin shell for someone who typed the URL.
  if (me && me.role !== "admin") {
    return <EmptyState title="Admins only">You don't have access to this page.</EmptyState>;
  }

  return (
    <>
      <PageHeader title="Admin" subtitle="Moderate listings, review loans and manage trusted lenders." />
      <div className="mb-6 flex gap-1 border-b border-line" role="tablist">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
              tab === t ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t}
            {t === "Automation" && !!failures?.length && (
              <span className="ml-1.5 rounded-full bg-danger px-1.5 text-xs text-white">{failures.length}</span>
            )}
          </button>
        ))}
      </div>
      {tab === "Loans" && <AllLoans />}
      {tab === "Members" && <Members />}
      {tab === "Listings" && <Listings />}
      {tab === "Automation" && <Automation failures={failures} />}
    </>
  );
}

function AllLoans() {
  const [status, setStatus] = useState<string>("");
  const loans = useQuery(api.loans.all, { status: status || undefined });
  return (
    <>
      <select value={status} onChange={(e) => setStatus(e.target.value)} className="mb-4 rounded-lg border border-line bg-white px-3 py-1.5 text-sm">
        <option value="">All statuses</option>
        <option value="requested">Pending</option>
        <option value="approved">Approved / out</option>
        <option value="returned">Returned</option>
        <option value="declined">Declined</option>
        <option value="cancelled">Cancelled</option>
      </select>
      {loans === undefined ? (
        <Loading />
      ) : loans.length === 0 ? (
        <EmptyState title="No loans" />
      ) : (
        <div className="space-y-3">
          {loans.map((l) => (
            <LoanCard key={l._id} loan={l} />
          ))}
        </div>
      )}
    </>
  );
}

function Members() {
  const users = useQuery(api.users.listAll);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { run, busy } = useRun();
  if (users === undefined) return <Loading />;
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full text-sm">
        <thead className="border-b border-line bg-stone-50 text-left text-xs uppercase tracking-wider text-muted">
          <tr>
            <th className="px-4 py-2 font-medium">Member</th>
            <th className="px-4 py-2 font-medium">Listings</th>
            <th className="px-4 py-2 font-medium">Status</th>
            <th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {users.map((u) => (
            <tr key={u._id}>
              <td className="px-4 py-3">
                <div className="font-medium">{u.name}</div>
                <div className="text-xs text-muted">{u.email}</div>
              </td>
              <td className="px-4 py-3">{u.activeListings}</td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-2">
                  {u.role === "admin" && <Badge tone="blue">Admin</Badge>}
                  {u.trustedLender && <TrustedBadge />}
                </div>
              </td>
              <td className="px-4 py-3 text-right">
                <Button
                  size="sm"
                  variant={u.trustedLender ? "ghost" : "secondary"}
                  busy={busy === u._id}
                  onClick={() =>
                    run(
                      u._id,
                      () => setTrusted({ userId: u._id, trusted: !u.trustedLender }),
                      u.trustedLender ? `Removed Trusted Lender from ${u.name}` : `${u.name} is now a Trusted Lender`,
                    )
                  }
                >
                  {u.trustedLender ? "Remove trusted" : "Mark trusted"}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Listings() {
  const tools = useQuery(api.tools.browse, {});
  const remove = useMutation(api.tools.remove);
  const { run, busy } = useRun();
  if (tools === undefined) return <Loading />;
  if (!tools.length) return <EmptyState title="No active listings" />;
  return (
    <div className="space-y-2">
      {tools.map((t) => (
        <Card key={t._id} className="flex items-center justify-between gap-4 py-3">
          <div>
            <span className="font-medium">{t.name}</span>{" "}
            <span className="text-sm text-muted">
              · {t.category} · by {t.owner.name}
            </span>
          </div>
          <Button
            size="sm"
            variant="danger"
            busy={busy === t._id}
            onClick={() => {
              if (!confirm(`Remove "${t.name}" from LendLoop? Open requests will be declined.`)) return;
              void run(t._id, () => remove({ toolId: t._id }), "Listing removed");
            }}
          >
            Remove
          </Button>
        </Card>
      ))}
    </div>
  );
}

function Automation({ failures }: { failures: { _id: string; type: string; at: number; detail?: string; loanId?: string }[] | undefined }) {
  if (failures === undefined) return <Loading />;
  if (!failures.length) {
    return <EmptyState title="No automation failures">Notifications and reminders are being delivered.</EmptyState>;
  }
  return (
    <div className="space-y-2">
      {failures.map((f) => (
        <Card key={f._id} className="py-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="danger">{f.type.replace("_", " ")}</Badge>
            <span className="text-muted">{relativeTime(f.at)}</span>
            {f.loanId && <span className="font-mono text-xs text-muted">loan {f.loanId}</span>}
          </div>
          {f.detail && <p className="mt-1.5 font-mono text-xs text-stone-700">{f.detail}</p>}
        </Card>
      ))}
    </div>
  );
}
