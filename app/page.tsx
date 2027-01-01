import Link from "next/link";
import PublicShell from "@/components/PublicShell";

// Herkese açık tanıtım sayfası. Giriş yapmış kullanıcılar middleware
// tarafından doğrudan /dashboard'a yönlendirilir.

const FEATURES = [
  {
    title: "Öğrenci ve ders takibi",
    text: "Öğrencilerini, ders ücretlerini ve notlarını tek yerde tut. Yapılan ve planlanan dersleri ayrı ayrı gör.",
  },
  {
    title: "Haftalık takvim",
    text: "Tek seferlik ya da her hafta tekrarlayan dersler planla; dersleri sürükleyip bırakarak taşı.",
  },
  {
    title: "Gelir ve ödeme takibi",
    text: "Aylık tahmini gelirini, hakedişini ve tahsil edilen ödemeleri izle; ödenmemiş dersleri kolayca bul.",
  },
  {
    title: "Google Takvim senkronizasyonu",
    text: "İstersen planlı derslerin Google Takvim'ine otomatik olarak eklenir ve güncel tutulur.",
  },
];

export default function Home() {
  return (
    <PublicShell>
      <section className="text-center py-6 md:py-10">
        <h1 className="text-2xl md:text-3xl font-bold text-ink">Özel derslerini tek yerden yönet</h1>
        <p className="text-sm md:text-base text-muted mt-3 max-w-xl mx-auto">
          S.Gencer Ders Takip; özel ders programı, öğrenci, gelir ve ödeme takibi için geliştirilmiş kişisel bir
          uygulamadır. Yalnızca sahibinin kullanımına açıktır; yeni kullanıcı kaydı alınmamaktadır.
        </p>
        <div className="mt-6 flex justify-center">
          <Link href="/login" className="btn-primary px-6 py-2.5">
            Giriş Yap
          </Link>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 mt-4">
        {FEATURES.map((f) => (
          <div key={f.title} className="card p-5">
            <h2 className="text-sm font-semibold text-ink">{f.title}</h2>
            <p className="text-sm text-muted mt-1.5 leading-relaxed">{f.text}</p>
          </div>
        ))}
      </section>

      <section className="card p-5 mt-6 text-sm text-muted leading-relaxed">
        <h2 className="text-sm font-semibold text-ink mb-1.5">Google Takvim verilerin hakkında</h2>
        <p>
          Google Takvim bağlantısı isteğe bağlıdır. Bağlarsan uygulama yalnızca kendi oluşturduğu ders etkinliklerini
          ekler, günceller ve siler; takvimindeki diğer etkinlikleri okumaz. Ayrıntılar için{" "}
          <Link href="/privacy" className="text-indigo-600 underline hover:text-indigo-700">
            Gizlilik Politikası
          </Link>{" "}
          ve{" "}
          <Link href="/terms" className="text-indigo-600 underline hover:text-indigo-700">
            Kullanım Koşulları
          </Link>{" "}
          sayfalarına bakabilirsin.
        </p>
      </section>
    </PublicShell>
  );
}
