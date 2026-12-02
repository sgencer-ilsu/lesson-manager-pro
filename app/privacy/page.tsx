import type { Metadata } from "next";
import PublicShell, { LegalHeading, Section } from "@/components/PublicShell";

export const metadata: Metadata = {
  title: "Gizlilik Politikası · S.GENCER DERS TAKİP",
};

const CONTACT_EMAIL = "serdargncr@gmail.com";

// NOT: Bu metin, uygulamanın kodda GERÇEKTEN yaptığı şeyi anlatır
// (bkz. lib/google.ts, app/api/google/*). Google entegrasyonunda bir
// davranış değişirse bu sayfa da güncellenmelidir.

export default function PrivacyPage() {
  return (
    <PublicShell>
      <LegalHeading title="Gizlilik Politikası" updated="2 Aralık 2026" />

      <Section title="1. Kapsam">
        <p>
          Bu politika, <strong>S.Gencer Ders Takip</strong> web uygulamasının (lesson-manager-pro.vercel.app) hangi
          verileri topladığını, bunları nasıl kullandığını ve nerede sakladığını açıklar. Uygulama, sahibinin özel ders
          programını, öğrencilerini ve ödemelerini takip etmesi için geliştirilmiş kişisel bir uygulamadır; yeni
          kullanıcı kaydı alınmaz ve yalnızca mevcut hesapla giriş yapılabilir.
        </p>
      </Section>

      <Section title="2. Topladığımız veriler">
        <ul>
          <li>
            <strong>Hesap bilgileri:</strong> Giriş için kullandığın e-posta adresi ve şifre. Şifreler, kimlik
            doğrulama hizmeti (Supabase Auth) tarafından işlenir; uygulama şifreni düz metin olarak görmez veya
            saklamaz.
          </li>
          <li>
            <strong>Uygulamaya kendin girdiğin veriler:</strong> Öğrenci bilgileri (ad, okul, ders, veli adı,
            telefon, e-posta, ders ücreti, notlar), planlanan ve yapılan dersler (tarih, saat, konu, not, ücret) ve
            ödeme durumları.
          </li>
          <li>
            <strong>Google Takvim bağlantısı (isteğe bağlı):</strong> Google hesabını bağlarsan Google&apos;ın
            verdiği yenileme anahtarı (refresh token) ve takvimine eklenen her ders etkinliğinin Google kimliği
            (event ID).
          </li>
        </ul>
        <p>Uygulama reklam, analiz veya izleme aracı kullanmaz.</p>
      </Section>

      <Section title="3. Google kullanıcı verileri">
        <p>Uygulama, Google hesabından yalnızca şu izni (kapsamı) ister:</p>
        <ul>
          <li>
            <code>https://www.googleapis.com/auth/calendar.events</code>: Takvim etkinliklerini görüntüleme ve
            düzenleme.
          </li>
        </ul>
        <p>Bu izin yalnızca şu amaçlarla kullanılır:</p>
        <ul>
          <li>
            Uygulamada planladığın dersleri Google Takvim&apos;indeki <strong>birincil (primary) takvime</strong>{" "}
            etkinlik olarak <strong>eklemek</strong>, ders değiştiğinde <strong>güncellemek</strong> ve uygulamada
            silinen derslerin etkinliklerini <strong>silmek</strong>. Etkinliklerde öğrenci adı, ders/konu, ders
            notu, tarih ve saat bulunur. Senkronizasyon, yaklaşık son 14 gün ile önümüzdeki 120 gün arasındaki
            dersleri kapsar.
          </li>
          <li>
            Uygulamanın kendi oluşturduğu etkinlikleri, onlara eklenen gizli bir etiketle{" "}
            (<code>appSource=ders-takip</code>) bulmak. Bağlantının çalışıp çalışmadığını kontrol ederken de yalnızca
            bu etiketli etkinlikler sorgulanır.
          </li>
        </ul>
        <p>
          Uygulama, takvimindeki <strong>kendi oluşturmadığı etkinlikleri okumaz, değiştirmez veya silmez</strong>.
          Google Takvim&apos;inden hiçbir etkinlik içeriği uygulamanın veritabanına kaydedilmez; yalnızca
          uygulamanın oluşturduğu etkinliklerin kimlikleri saklanır.
        </p>
        <p>
          S.Gencer Ders Takip&apos;in Google API&apos;lerinden alınan bilgileri kullanması ve başka bir uygulamaya
          aktarması,{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
            Google API Services User Data Policy
          </a>{" "}
          kurallarına, Sınırlı Kullanım (Limited Use) gereksinimleri dahil olmak üzere uyar. Google verileri reklam
          amacıyla kullanılmaz, satılmaz ve yapay zekâ modellerini eğitmek için kullanılmaz.
        </p>
      </Section>

      <Section title="4. Verilerin saklandığı yer">
        <ul>
          <li>
            Hesap bilgilerin, girdiğin tüm uygulama verileri ve Google yenileme anahtarı{" "}
            <strong>Supabase</strong> (bulut PostgreSQL veritabanı ve kimlik doğrulama hizmeti) üzerinde saklanır.
            Öğrenci, ders ve plan tablolarında satır bazlı güvenlik (Row Level Security) açıktır; her kullanıcı
            yalnızca kendi kayıtlarına erişebilir.
          </li>
          <li>
            Web uygulaması <strong>Vercel</strong> üzerinde barındırılır. Google Takvim ile iletişim, Vercel
            üzerindeki uygulama sunucusundan yapılır.
          </li>
          <li>Takvime eklenen ders etkinlikleri, senin Google hesabında (Google Takvim) durur.</li>
        </ul>
      </Section>

      <Section title="5. Paylaşım">
        <p>
          Verilerin hiçbir üçüncü tarafla paylaşılmaz, satılmaz veya kiralanmaz. Yalnızca uygulamanın çalışması için
          gerekli altyapı hizmetleri (Supabase, Vercel ve Takvim senkronizasyonu için Google) verileri bizim adımıza
          işler. Yasal bir zorunluluk olması durumu bunun dışındadır.
        </p>
      </Section>

      <Section title="6. Saklama süresi ve silme">
        <ul>
          <li>Verilerin, hesabın açık olduğu sürece saklanır.</li>
          <li>
            Google erişimini istediğin an{" "}
            <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">
              Google Hesabı → Üçüncü taraf erişimi
            </a>{" "}
            sayfasından iptal edebilirsin. Bu durumda uygulama takvimine bir daha erişemez. Daha önce takvimine
            eklenmiş ders etkinlikleri otomatik olarak silinmez; istersen bunları Google Takvim&apos;den
            silebilirsin.
          </li>
          <li>
            Hesabının ve tüm verilerinin (saklanan Google yenileme anahtarı dahil) silinmesini istersen{" "}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> adresine yazabilirsin.
          </li>
        </ul>
      </Section>

      <Section title="7. Güvenlik">
        <p>
          Uygulamayla tüm iletişim HTTPS üzerinden şifreli olarak yapılır. Verilere erişim, giriş yapmış kullanıcıyla
          sınırlıdır. Hiçbir sistem tam güvenlik garantisi veremese de verilerini korumak için makul önlemler
          alınır.
        </p>
      </Section>

      <Section title="8. Değişiklikler">
        <p>
          Bu politika güncellenebilir. Güncel sürüm her zaman bu sayfada yayımlanır ve üstteki &quot;Son
          güncelleme&quot; tarihi değiştirilir.
        </p>
      </Section>

      <Section title="9. İletişim">
        <p>
          Sorular ve talepler için: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      </Section>
    </PublicShell>
  );
}
