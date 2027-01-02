"use client";

import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/** Telefonda (yan menü gizliyken) üstte görünen ince başlık: logo + çıkış. */
export default function MobileTopBar() {
  const router = useRouter();

  async function signOut() {
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <header
      className="md:hidden sticky top-0 z-40 flex items-center justify-between gap-3 px-4 h-12 border-b border-slate-200 bg-white/95 backdrop-blur"
      style={{ paddingTop: "env(safe-area-inset-top)", height: "calc(3rem + env(safe-area-inset-top))" }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white font-black text-[11px] shrink-0">
          SG
        </div>
        <div className="text-[13px] font-bold text-ink truncate">
          S.GENCER <span className="font-medium text-muted">Ders Takip</span>
        </div>
      </div>
      <button onClick={signOut} className="text-xs font-semibold text-slate-500 px-2 py-2 -mr-2 [touch-action:manipulation]">
        Çıkış
      </button>
    </header>
  );
}
