import type { ReactNode } from "react";

export default function Card({
  title,
  value,
  subtitle,
  icon,
  accent = "#4f46e5",
}: {
  title: string;
  value: string;
  subtitle?: string;
  icon: ReactNode;
  accent?: string;
}) {
  return (
    <div className="card flex items-center gap-2.5 p-3 min-w-0 sm:gap-3.5 sm:p-[18px] sm:flex-1 sm:min-w-[200px]">
      <div
        className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0"
        style={{ background: `${accent}14`, color: accent }}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-xs text-muted font-medium">{title}</div>
        <div className="text-[17px] sm:text-xl font-bold text-ink truncate tabular-nums">{value}</div>
        {subtitle && <div className="hidden sm:block text-[11px] text-muted/80">{subtitle}</div>}
      </div>
    </div>
  );
}
