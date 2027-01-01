"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ensureRecurringInstances, materializeDue, deduplicatePlanned, revertFutureMaterializations } from "@/lib/data";
import SidebarAgenda from "./SidebarAgenda";
import { NAV_ITEMS } from "./navItems";



export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();
  const [googleOk, setGoogleOk] = useState<boolean | null>(null);
  const [syncing, setSyncing] = useState(false);

  async function signOut() {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  async function checkGoogle() {
    try {
      const res = await fetch("/api/google/status");
      const json = await res.json();
      setGoogleOk(json.connected === true);
    } catch {
      setGoogleOk(false);
    }
  }

  async function manualResync() {
    setSyncing(true);
    try {
      await fetch("/api/google/resync", { method: "POST" });
      await checkGoogle();
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    async function run() {
      try {
        await deduplicatePlanned(supabase);
        await revertFutureMaterializations(supabase);
        await ensureRecurringInstances(supabase);
        await materializeDue(supabase);
        fetch("/api/google/resync", { method: "POST" }).catch(() => {});
      } catch {
        // sessizce geç — bir sonraki tetiklemede tekrar denenecek
      }
    }
    run();
    checkGoogle();
    const interval = setInterval(run, 60000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <aside className="hidden md:flex w-[260px] shrink-0 border-r border-slate-200 bg-white flex-col py-5 px-3 h-screen sticky top-0 overflow-hidden">
      <div className="flex items-center gap-2 px-2 mb-8 shrink-0">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white font-black text-sm">
          SG
        </div>
        <div className="leading-tight">
          <div className="text-[13px] font-bold text-ink">S.GENCER</div>
          <div className="text-[10px] text-muted tracking-wide">DERS TAKİP</div>
        </div>
      </div>

      <nav className="nav-group shrink-0">
        {NAV_ITEMS.map((item) => {
          const active = pathname.startsWith(item.href);
          return (
            <Link key={item.href} href={item.href} className={`nav-btn ${active ? "active" : ""}`}>
              <span className={active ? "text-indigo-600" : "text-slate-400"}>{item.icon}</span>
              {item.label}
            </Link>
          );
        })}
      </nav>

      <SidebarAgenda />

      {/* Google Takvim durumu */}
      <div className="mt-3 px-2 shrink-0">
        {googleOk === false ? (
          <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs">
            <div className="text-red-600 font-semibold mb-1">⚠ Google Takvim bağlı değil</div>
            <a
              href="/api/google/connect"
              className="text-indigo-600 underline hover:text-indigo-700"
            >
              Yeniden bağlan
            </a>
          </div>
        ) : googleOk === true ? (
          <button
            onClick={manualResync}
            disabled={syncing}
            className="w-full text-left text-[11px] text-muted hover:text-ink px-1 py-1 transition-colors"
          >
            {syncing ? "⏳ Senkronize ediliyor…" : "✓ Google Takvim bağlı · Sync"}
          </button>
        ) : null}
      </div>

      <div className="border-t border-slate-200 mt-3 pt-3 shrink-0">
        <button onClick={signOut} className="nav-btn w-full text-red-600 hover:text-red-700 hover:bg-red-50">
          Çıkış Yap
        </button>
      </div>
    </aside>
  );
}
