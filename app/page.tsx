import { Suspense } from "react";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { PoolSearch } from "@/app/components/PoolSearch";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)]">
      <header className="sticky top-0 z-20 border-b border-neutral-800/80 bg-[var(--background)]/80 px-4 backdrop-blur sm:px-6">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between">
          <Link href="/" className="flex items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/70">
            <span className="flex size-7 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-emerald-500">
              <BarChart3 size={15} className="text-white" aria-hidden />
            </span>
            <span className="text-sm font-semibold tracking-tight text-neutral-50">DLMM Liquidity Tracker</span>
          </Link>
          <nav className="flex items-center gap-1 text-sm text-neutral-400">
            <a href="https://www.meteora.ag/" target="_blank" rel="noopener noreferrer" className="rounded-md px-3 py-2 hover:text-neutral-100">
              Meteora
            </a>
            <a href="https://jup.ag/" target="_blank" rel="noopener noreferrer" className="rounded-md px-3 py-2 hover:text-neutral-100">
              Jupiter
            </a>
          </nav>
        </div>
      </header>

      <main className="flex-1 px-4 pb-20 pt-10 sm:px-6 sm:pt-14">
        <div className="mx-auto max-w-6xl">
          <div className="mb-6">
            <h1 className="text-2xl font-semibold tracking-tight text-neutral-50 sm:text-3xl">Find a pool</h1>
            <p className="mt-1.5 text-sm text-neutral-400 sm:text-base">
              Search every Meteora DLMM pool, then open it to see its full bin liquidity map.
            </p>
          </div>
          <Suspense>
            <PoolSearch />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
