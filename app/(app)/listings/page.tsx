"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { CATEGORIES, CONDITIONS, type Category, type Condition } from "@/convex/lib/validators";
import { Badge, Button, Card, EmptyState, Field, Loading, Modal, PageHeader, inputClass, useRun } from "@/components/ui";
import { formatDate } from "@/lib/format";

type Listing = FunctionReturnType<typeof api.tools.mine>[number];

export default function ListingsPage() {
  const tools = useQuery(api.tools.mine);
  const remove = useMutation(api.tools.remove);
  const { run, busy } = useRun();
  const [editing, setEditing] = useState<Listing | "new" | null>(null);

  return (
    <>
      <PageHeader
        title="My listings"
        subtitle="Tools you're lending to the neighborhood."
        action={<Button onClick={() => setEditing("new")}>+ List a tool</Button>}
      />

      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <EmptyState title="You haven't listed anything yet">
          Got a ladder, a drill or a hedge trimmer sitting idle?{" "}
          <button className="font-medium text-brand underline" onClick={() => setEditing("new")}>
            List it
          </button>
          .
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {tools.map((t) => (
            <Card key={t._id} className="flex flex-wrap items-center gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{t.name}</h3>
                  {t.availability.status === "available" ? (
                    <Badge tone="brand">Available</Badge>
                  ) : t.availability.overdue ? (
                    <Badge tone="danger">Overdue since {formatDate(t.availability.until)}</Badge>
                  ) : (
                    <Badge tone="warn">Lent out until {formatDate(t.availability.until)}</Badge>
                  )}
                  {t.pendingRequests > 0 && (
                    <Link href="/incoming">
                      <Badge tone="warn">
                        {t.pendingRequests} pending request{t.pendingRequests > 1 ? "s" : ""}
                      </Badge>
                    </Link>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {t.category} · {t.condition} condition
                </p>
                {t.description && <p className="mt-2 line-clamp-2 text-sm text-stone-600">{t.description}</p>}
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setEditing(t)}>
                  Edit
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  busy={busy === t._id}
                  onClick={() => {
                    if (!confirm(`Remove "${t.name}"? Pending requests will be declined.`)) return;
                    void run(t._id, () => remove({ toolId: t._id }), "Listing removed");
                  }}
                >
                  Remove
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "List a tool" : "Edit listing"}>
        {editing !== null && <ToolForm initial={editing === "new" ? undefined : editing} onDone={() => setEditing(null)} />}
      </Modal>
    </>
  );
}

function ToolForm({ initial, onDone }: { initial?: Listing; onDone: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const { run, busy } = useRun();
  const [name, setName] = useState(initial?.name ?? "");
  const [category, setCategory] = useState<Category>(initial?.category ?? "Power tools");
  const [condition, setCondition] = useState<Condition>(initial?.condition ?? "Good");
  const [description, setDescription] = useState(initial?.description ?? "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const fields = { name, category, condition, description };
    const ok = await run(
      "save",
      async () => {
        if (initial) await update({ toolId: initial._id, ...fields });
        else await create(fields);
        return true;
      },
      initial ? "Listing updated" : "Your tool is listed",
    );
    if (ok) onDone();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Name">
        <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Cordless drill" className={inputClass} autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category">
          <select value={category} onChange={(e) => setCategory(e.target.value as Category)} className={inputClass}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Condition">
          <select value={condition} onChange={(e) => setCondition(e.target.value as Condition)} className={inputClass}>
            {CONDITIONS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Description" hint="What's included, any quirks, pick-up notes. Don't include your address or phone number.">
        <textarea maxLength={1000} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" busy={busy === "save"}>
          {initial ? "Save changes" : "List tool"}
        </Button>
      </div>
    </form>
  );
}
