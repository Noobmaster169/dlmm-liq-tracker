import { PoolSearch } from "@/app/components/PoolSearch";

export default function Home() {
  return (
    <div className="min-h-screen bg-[var(--background)] flex flex-col">
      <main className="flex-1 px-4 sm:px-6 pt-16 pb-16">
        <div className="max-w-5xl mx-auto">
          <div className="mb-8">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight mb-2">
              Meteora Liquidity{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-emerald-400">Tracker</span>
            </h1>
            <p className="text-gray-400 text-sm sm:text-base max-w-xl">
              Find any Meteora DLMM pool and open its full bin liquidity map. Spot gaps, see where LPs are concentrated,
              and plan your range.
            </p>
          </div>

          <PoolSearch />
        </div>
      </main>

      <footer className="border-t border-white/[0.06] px-6 py-6">
        <div className="max-w-5xl mx-auto flex items-center justify-between text-xs text-gray-600">
          <span>Meteora DLMM Liquidity Tracker</span>
          <div className="flex items-center gap-4">
            <a href="https://www.meteora.ag/" target="_blank" rel="noopener noreferrer" className="hover:text-gray-400 transition-colors">
              Meteora
            </a>
            <a href="https://jup.ag/" target="_blank" rel="noopener noreferrer" className="hover:text-gray-400 transition-colors">
              Jupiter
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
