import Link from "next/link";
import type { ReactNode } from "react";

/** Giriş gerektirmeyen herkese açık sayfaların (tanıtım, gizlilik, koşullar)
 *  ortak çerçevesi: üstte logo, altta yasal bağlantılar. */
export default function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-[#1a2338]">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center text-white font-black text-sm">
              SG
            </div>
            <div className="leading-tight">
              <div className="text-[13px] font-bold text-white">S.GENCER</div>
              <div className="text-[10px] text-muted tracking-wide">DERS TAKİP</div>
            </div>
          </Link>
          <Link href="/login" className="btn-primary text-sm px-4 py-2">
            Giriş Yap
          </Link>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 py-8">{children}</main>

      <footer className="border-t border-[#1a2338]">
        <div className="max-w-3xl mx-auto px-4 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
          <span>© {new Date().getFullYear()} S.Gencer Ders Takip</span>
          <nav className="flex gap-4">
            <Link href="/" className="hover:text-white">Ana Sayfa</Link>
            <Link href="/privacy" className="hover:text-white">Gizlilik Politikası</Link>
            <Link href="/terms" className="hover:text-white">Kullanım Koşulları</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** Yasal metin sayfaları için başlık + bölüm yardımcıları. */
export function LegalHeading({ title, updated }: { title: string; updated: string }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-bold text-white">{title}</h1>
      <p className="text-xs text-muted mt-1">Son güncelleme: {updated}</p>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="text-base font-semibold text-white mb-2">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-[#cbd5e1] [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_a]:text-blue-400 [&_a:hover]:text-blue-300 [&_a]:underline [&_code]:text-[12px] [&_code]:bg-[#152238] [&_code]:px-1 [&_code]:rounded">
        {children}
      </div>
    </section>
  );
}
