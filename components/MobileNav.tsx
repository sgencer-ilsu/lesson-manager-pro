"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS } from "./navItems";

export default function MobileNav() {
  const pathname = usePathname();

  return (
    <nav
      className="fixed bottom-0 inset-x-0 z-50 grid grid-cols-5 md:hidden border-t border-slate-200 bg-white/95 backdrop-blur shadow-[0_-4px_16px_-8px_rgba(15,23,42,0.12)]"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {NAV_ITEMS.map((item) => {
        const active = pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`min-w-0 min-h-[58px] flex flex-col items-center justify-center gap-0.5 px-1 text-[10.5px] font-medium select-none [touch-action:manipulation] [-webkit-tap-highlight-color:transparent] active:bg-slate-50 ${
              active ? "text-indigo-600" : "text-slate-500"
            }`}
          >
            <span className={`flex items-center justify-center w-12 h-7 rounded-full transition-colors ${active ? "bg-indigo-50" : ""}`}>{item.icon}</span>
            <span className="truncate max-w-full">{item.short}</span>
          </Link>
        );
      })}
    </nav>
  );
}
