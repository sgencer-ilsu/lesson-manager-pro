"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const supabase = createClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      // Uygulama tek kullanıcılı: yeni kayıt kapalı (Supabase'de de
      // "Allow new users to sign up" kapalı), sadece giriş yapılır.
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      router.push("/dashboard");
      router.refresh();
    } catch (err: any) {
      setError(err.message || "Bir hata oluştu.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-purple-600 text-white font-black text-xl mb-4">
            SG
          </div>
          <h1 className="text-xl font-bold text-white">S.GENCER DERS TAKİP</h1>
          <p className="text-sm text-muted mt-1">Ders programını ve gelirini tek yerden yönet</p>
        </div>

        <form onSubmit={handleSubmit} className="card p-6 space-y-4">
          <h2 className="text-sm font-semibold text-white">Giriş Yap</h2>

          <div>
            <label className="block text-xs text-muted mb-1">E-posta</label>
            <input
              type="email"
              required
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="sen@ornek.com"
            />
          </div>
          <div>
            <label className="block text-xs text-muted mb-1">Şifre</label>
            <input
              type="password"
              required
              minLength={6}
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>

          {error && <p className="text-sm text-red-400">{error}</p>}

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? "Bekleyin…" : "Giriş Yap"}
          </button>
        </form>

        <p className="text-xs text-muted text-center mt-6">
          Bu, kişisel kullanım için özel bir uygulamadır; yeni kayıt alınmamaktadır.
        </p>
        <p className="text-xs text-muted text-center mt-3 space-x-3">
          <Link href="/privacy" className="hover:text-white underline">Gizlilik Politikası</Link>
          <Link href="/terms" className="hover:text-white underline">Kullanım Koşulları</Link>
        </p>
      </div>
    </div>
  );
}
