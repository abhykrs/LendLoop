"use client";

import { usePreloadedQuery, type Preloaded } from "convex/react";
import type { api } from "@/convex/_generated/api";
import { EmptyState } from "./ui";

export function PublicToolList({ preloaded }: { preloaded: Preloaded<typeof api.tools.listPublic> }) {
  const tools = usePreloadedQuery(preloaded);
  if (!tools.length) {
    return <EmptyState title="Nothing listed yet">Be the first neighbor to lend something.</EmptyState>;
  }
  const byCategory = Map.groupBy(tools, (t) => t.category);
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {[...byCategory].map(([category, items]) => (
        <div key={category} className="rounded-xl border border-line bg-white p-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{category}</h3>
          <ul className="space-y-1.5">
            {items.map((t) => (
              <li key={t._id} className="text-sm">
                {t.name}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
