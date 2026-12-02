/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import type { Id } from "../convex/_generated/dataModel";
import { api } from "../convex/_generated/api";
import { addDays, todayUtc } from "../convex/lib/dates";

export const modules = import.meta.glob("../convex/**/*.ts");

export const today = () => todayUtc();
export const inDays = (n: number) => addDays(todayUtc(), n);

type Person = { key: string; name: string; email: string };

export const ALICE: Person = { key: "alice", name: "Alice Lender", email: "alice@example.com" };
export const BOB: Person = { key: "bob", name: "Bob Borrower", email: "bob@example.com" };
export const MALLORY: Person = { key: "mallory", name: "Mallory Other", email: "mallory@example.com" };
export const ADMIN: Person = { key: "admin", name: "Ada Admin", email: "admin@example.com" };

export async function setup() {
  process.env.ADMIN_EMAILS = ADMIN.email;
  const t = convexTest(schema, modules);
  const as = (p: Person) =>
    t.withIdentity({ subject: `user_${p.key}`, name: p.name, email: p.email, emailVerified: true });

  const ids: Record<string, Id<"users">> = {};
  for (const p of [ALICE, BOB, MALLORY, ADMIN]) ids[p.key] = await as(p).mutation(api.users.store, {});

  const drill = await as(ALICE).mutation(api.tools.create, {
    name: "Cordless drill",
    category: "Power tools",
    condition: "Good",
    description: "18V, two batteries.",
  });

  return { t, as, ids, drill };
}
