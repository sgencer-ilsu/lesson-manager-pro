import type { Metadata } from "next";
import Link from "next/link";
import PublicShell, { LegalHeading, Section } from "@/components/PublicShell";

export const metadata: Metadata = {
  title: "Kullanım Koşulları · S.GENCER DERS TAKİP",
};

const CONTACT_EMAIL = "serdargncr@gmail.com";

export default function TermsPage() {
  return (
    <PublicShell>
      <LegalHeading title="Kullanım Koşulları" updated="2 Aralık 2026" />

      <Section title="1. Hizmet">
        <p>
          <strong>S.Gencer Ders Takip</strong> (lesson-manager-pro.vercel.app), özel ders programı, öğrenci,
          gelir ve ödeme takibi için geliştirilmiş kişisel bir web uygulamasıdır.
          Uygulamayı kullanarak bu koşulları kabul etmiş olursun.
        </p>
      </Section>

      <Section title="2. Hesap">
        <ul>
          <li>
            Uygulama yalnızca sahibinin kişisel kullanımı içindir. Yeni kullanıcı kaydı kapalıdır; giriş yalnızca
            mevcut hesapla e-posta ve şifre kullanılarak yapılabilir.
          </li>
          <li>Hesap bilgilerinin gizliliğinden ve hesabınla yapılan işlemlerden sen sorumlusun.</li>
        </ul>
      </Section>

      <Section title="3. Verilerin ve sorumluluğun">
        <ul>
          <li>Uygulamaya girdiğin tüm veriler sana aittir.</li>
          <li>
            Öğrencilerine ve velilerine ait kişisel bilgileri (ad, telefon, e-posta vb.) uygulamaya girerken, bunun
            için gerekli izin ve yasal dayanağa sahip olmak senin sorumluluğundadır.
          </li>
          <li>Uygulamayı yasalara aykırı amaçlarla kullanamazsın.</li>
        </ul>
      </Section>

      <Section title="4. Google Takvim entegrasyonu">
        <p>
          Google Takvim bağlantısı isteğe bağlıdır. Bağladığında uygulama, planladığın dersleri Google
          Takvim&apos;indeki birincil takvime ekler, günceller ve siler. Bu verilerin nasıl işlendiği{" "}
          <Link href="/privacy">Gizlilik Politikası</Link>&apos;nda açıklanmıştır. Google hizmetlerinin kullanımı
          ayrıca Google&apos;ın kendi koşullarına tabidir.
        </p>
      </Section>

      <Section title="5. Hizmetin sunulması">
        <ul>
          <li>
            Uygulama &quot;olduğu gibi&quot; sunulur. Kesintisiz veya hatasız çalışacağı garanti edilmez. Ders
            ücretleri, gelir ve ödeme hesaplamaları bilgi amaçlıdır; resmi muhasebe kaydı yerine geçmez.
          </li>
          <li>Önemli verilerini düzenli olarak dışa aktarıp yedeklemen önerilir.</li>
          <li>Uygulamanın özellikleri zaman içinde değiştirilebilir veya hizmet sonlandırılabilir.</li>
        </ul>
      </Section>

      <Section title="6. Sorumluluğun sınırı">
        <p>
          Yürürlükteki hukukun izin verdiği ölçüde, uygulamanın kullanımından veya kullanılamamasından doğan veri
          kaybı, kazanç kaybı ya da dolaylı zararlardan sorumluluk kabul edilmez.
        </p>
      </Section>

      <Section title="7. Hesabın sonlandırılması">
        <p>
          Hesabını ve verilerini istediğin zaman silinmesini talep ederek kapatabilirsin. Bu koşullara aykırı
          kullanım halinde hesaba erişim durdurulabilir.
        </p>
      </Section>

      <Section title="8. Değişiklikler">
        <p>
          Bu koşullar güncellenebilir. Güncel sürüm her zaman bu sayfada yayımlanır; değişiklikten sonra uygulamayı
          kullanmaya devam etmen güncel koşulları kabul ettiğin anlamına gelir.
        </p>
      </Section>

      <Section title="9. İletişim">
        <p>
          Sorular için: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      </Section>
    </PublicShell>
  );
}
