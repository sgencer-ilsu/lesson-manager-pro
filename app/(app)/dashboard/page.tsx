"use client";

import { useEffect, useState, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import Card from "@/components/Card";
import { WalletIcon, TrendingUpIcon, CheckCircleIcon, CalendarIcon, AlertIcon } from "@/components/icons";
import MonthlyEarningsChart from "@/components/MonthlyEarningsChart";
import UnpaidLessonsPanel from "@/components/UnpaidLessonsPanel";
import StudentEarningsRankingPanel from "@/components/StudentEarningsRankingPanel";
import { getDashboardTotals, getMonthlyEarnings, type MonthlyEarning } from "@/lib/data";
import { money, monthKey, TR_DAYS, TR_MONTHS } from "@/lib/utils";

export default function DashboardPage() {
  const sb = createClient();
  const [now, setNow] = useState(new Date());
  const [totals, setTotals] = useState({ planned: 0, earned: 0, paid: 0, unpaid: 0, count: 0, doneCount: 0 });
  const [earnings, setEarnings] = useState<MonthlyEarning[] | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async () => {
    // Kart ve grafik AYNI anda, aynı tanımla yüklenir ve birlikte güncellenir
    // (eskiden grafik sadece sayfa açılışında yükleniyordu, kart dakikada bir).
    const [tot, months] = await Promise.all([getDashboardTotals(sb, monthKey()), getMonthlyEarnings(sb)]);
    setTotals(tot);
    setEarnings(months);
  }, [sb]);

  useEffect(() => {
    load();
    const interval = setInterval(load, 60000);
    return () => clearInterval(interval);
  }, [load]);

  return (
    <div className="space-y-4 max-w-[1200px]">
      <div>
        <h1 className="text-2xl font-bold text-ink mb-1">Dashboard</h1>
        <div className="flex items-center gap-3 text-sm text-muted">
          <span>
            {now.getDate()} {TR_MONTHS[now.getMonth()]} {now.getFullYear()} • {TR_DAYS[(now.getDay() + 6) % 7]}
          </span>
          <span className="font-mono">{now.toLocaleTimeString("tr-TR")}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:flex sm:gap-4 sm:flex-wrap [&>*:last-child]:col-span-2">
        <Card title="Aylık Gelir" value={money(totals.planned)} subtitle="Bu ay planlanan tüm dersler" icon={<WalletIcon />} accent="#4f46e5" />
        <Card title="Yapılan" value={money(totals.earned)} subtitle="Bu ay yapılmış dersler" icon={<TrendingUpIcon />} accent="#10b981" />
        <Card title="Alınan" value={money(totals.paid)} subtitle="Ödenen (peşin dahil)" icon={<CheckCircleIcon />} accent="#f59e0b" />
        <Card title="Alınmayan" value={money(totals.unpaid)} subtitle="Aylık gelir − alınan" icon={<AlertIcon />} accent="#ef4444" />
        <Card title="Ders Sayısı" value={`${totals.doneCount}/${totals.count}`} subtitle="Bu ay · yapılan / planlanan" icon={<CalendarIcon />} accent="#8b5cf6" />
      </div>

      <MonthlyEarningsChart rows={earnings} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <UnpaidLessonsPanel />
        <StudentEarningsRankingPanel />
      </div>
    </div>
  );
}
