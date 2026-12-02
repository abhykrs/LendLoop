"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { CATEGORIES, type Category } from "@/convex/lib/validators";
import { Badge, Button, Card, EmptyState, Field, Loading, Modal, PageHeader, TrustedBadge, inputClass, useRun } from "@/components/ui";
import { addDaysIso, formatDate, formatRange, todayIso } from "@/lib/format";

type Tool = FunctionReturnType<typeof api.tools.browse>[number];

export default function BrowsePage() {
  const [category, setCategory] = useState<Category | undefined>();
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const tools = useQuery(api.tools.browse, { category });
  const [requesting, setRequesting] = useState<Tool | null>(null);

  const shown = tools?.filter((t) => !onlyAvailable || t.availability.status === "available");

  return (
    <>
      <PageHeader title="Browse tools" subtitle="Everything your neighbors are lending. Request one for the dates you need." />

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Chip active={!category} onClick={() => setCategory(undefined)}>
          All
        </Chip>
        {CATEGORIES.map((c) => (
          <Chip key={c} active={category === c} onClick={() => setCategory(c)}>
            {c}
          </Chip>
        ))}
        <label className="ml-auto flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={onlyAvailable} onChange={(e) => setOnlyAvailable(e.target.checked)} className="accent-brand" />
          Available now only
        </label>
      </div>

      {shown === undefined ? (
        <Loading />
      ) : shown.length === 0 ? (
        <EmptyState title="No tools here yet">Try another category, or list something of your own.</EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((t) => (
            <Card key={t._id} className="flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{t.name}</h3>
                  <p className="text-xs text-muted">
                    {t.category} · {t.condition} condition
                  </p>
                </div>
                {t.availability.status === "available" ? (
                  <Badge tone="brand">Available</Badge>
                ) : t.availability.overdue ? (
                  <Badge tone="danger">Overdue</Badge>
                ) : (
                  <Badge tone="warn">Out until {formatDate(t.availability.until)}</Badge>
                )}
              </div>
              {t.description && <p className="mt-3 line-clamp-3 text-sm text-stone-600">{t.description}</p>}
              {t.availability.upcoming.length > 0 && (
                <p className="mt-2 text-xs text-muted">
                  Booked: {t.availability.upcoming.slice(0, 2).map((u) => formatRange(u.startDate, u.endDate)).join(", ")}
                </p>
              )}
              <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                <span className="flex items-center gap-2 text-sm text-muted">
                  {t.isMine ? "Your listing" : `Lent by ${t.owner.name}`}
                  {t.owner.trustedLender && !t.isMine && <TrustedBadge />}
                </span>
                {!t.isMine &&
                  (t.hasOpenRequest ? (
                    <Badge tone="warn">Requested</Badge>
                  ) : (
                    <Button size="sm" onClick={() => setRequesting(t)}>
                      Request
                    </Button>
                  ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={!!requesting} onClose={() => setRequesting(null)} title={`Borrow ${requesting?.name ?? ""}`}>
        {requesting && <RequestForm tool={requesting} onDone={() => setRequesting(null)} />}
      </Modal>
    </>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1 text-sm ${
        active ? "border-brand bg-brand text-white" : "border-line bg-white text-stone-700 hover:border-stone-300"
      }`}
    >
      {children}
    </button>
  );
}

function RequestForm({ tool, onDone }: { tool: Tool; onDone: () => void }) {
  const request = useMutation(api.loans.request);
  const { run, busy } = useRun();
  const today = todayIso();
  const [startDate, setStart] = useState(addDaysIso(today, 1));
  const [endDate, setEnd] = useState(addDaysIso(today, 2));
  const [note, setNote] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const id = await run(
      "request",
      () => request({ toolId: tool._id, startDate, endDate, note: note || undefined }),
      `Request sent to ${tool.owner.name}`,
    );
    if (id) onDone();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="From">
          <input
            type="date"
            required
            min={today}
            max={addDaysIso(today, 90)}
            value={startDate}
            onChange={(e) => {
              setStart(e.target.value);
              if (e.target.value > endDate) setEnd(e.target.value);
            }}
            className={inputClass}
          />
        </Field>
        <Field label="Until (inclusive)">
          <input
            type="date"
            required
            min={startDate}
            max={addDaysIso(startDate || today, 29)}
            value={endDate}
            onChange={(e) => setEnd(e.target.value)}
            className={inputClass}
          />
        </Field>
      </div>
      {tool.availability.upcoming.length > 0 && (
        <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">
          Already booked: {tool.availability.upcoming.map((u) => formatRange(u.startDate, u.endDate)).join(", ")}
        </p>
      )}
      <Field label="Note to the lender" hint="Optional. What's it for? When can you pick it up?">
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={3} className={inputClass} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" busy={busy === "request"}>
          Send request
        </Button>
      </div>
    </form>
  );
}
