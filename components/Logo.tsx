import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
      <span className="grid size-8 place-items-center rounded-lg bg-brand text-white">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className="size-5" aria-hidden>
          <path d="M4 12a8 8 0 0 1 13.7-5.6M20 12a8 8 0 0 1-13.7 5.6" strokeLinecap="round" />
          <path d="M18 2.5v4h-4M6 21.5v-4h4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      LendLoop
    </Link>
  );
}
