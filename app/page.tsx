import Link from "next/link";
import { Show, SignInButton } from "@clerk/nextjs";
import { preloadQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";
import { PublicToolList } from "@/components/PublicToolList";
import { Logo } from "@/components/Logo";

// Rendered per request so the list is fresh; it then stays live via Convex.
export const dynamic = "force-dynamic";

export default async function Home() {
  const preloaded = await preloadQuery(api.tools.listPublic, {});

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6">
      <header className="flex items-center justify-between py-6">
        <Logo />
        <Show when="signed-out">
          <SignInButton mode="modal">
            <button className="rounded-lg px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand-soft">Sign in</button>
          </SignInButton>
        </Show>
      </header>

      <section className="py-12 sm:py-20">
        <p className="mb-3 text-sm font-medium uppercase tracking-wider text-brand">Neighborhood tool library</p>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
          Borrow what you need. Lend what you don&rsquo;t.
        </h1>
        <p className="mt-4 max-w-xl text-lg text-muted">
          LendLoop lets neighbors lend the tools sitting in their garage and borrow the ones they need, for a weekend or a week.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="rounded-lg bg-brand px-5 py-2.5 font-medium text-white shadow-sm hover:bg-brand-dark">
                Sign in to lend or borrow
              </button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <Link href="/tools" className="rounded-lg bg-brand px-5 py-2.5 font-medium text-white shadow-sm hover:bg-brand-dark">
              Open the board →
            </Link>
          </Show>
        </div>
      </section>

      <section className="pb-20">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-xl font-semibold">Available right now</h2>
          <span className="text-sm text-muted">Sign in to see details and request a tool</span>
        </div>
        <PublicToolList preloaded={preloaded} />
      </section>
    </div>
  );
}
