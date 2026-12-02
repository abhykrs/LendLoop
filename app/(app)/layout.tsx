"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Logo } from "@/components/Logo";
import { Loading, TrustedBadge } from "@/components/ui";

const NAV = [
  { href: "/tools", label: "Browse" },
  { href: "/listings", label: "My listings" },
  { href: "/requests", label: "My requests" },
  { href: "/incoming", label: "Incoming" },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const incoming = useQuery(api.loans.incoming, me ? {} : "skip");
  const pending = incoming?.filter((l) => l.status === "requested").length ?? 0;

  const nav = me?.role === "admin" ? [...NAV, { href: "/admin", label: "Admin" }] : NAV;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3 sm:px-6">
          <Logo />
          <nav className="-mx-2 flex flex-1 gap-1 overflow-x-auto">
            {nav.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${
                    active ? "bg-brand-soft text-brand-dark" : "text-muted hover:bg-stone-100 hover:text-ink"
                  }`}
                >
                  {item.label}
                  {item.href === "/incoming" && pending > 0 && (
                    <span className="ml-1.5 rounded-full bg-warn px-1.5 text-xs text-white">{pending}</span>
                  )}
                </Link>
              );
            })}
          </nav>
          <div className="flex items-center gap-3">
            {me?.trustedLender && (
              <span className="hidden sm:inline">
                <TrustedBadge />
              </span>
            )}
            <UserButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {isLoading || !me ? <Loading label="Setting up your account…" /> : children}
      </main>
    </div>
  );
}
