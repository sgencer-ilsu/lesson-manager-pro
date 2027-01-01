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
    <div className="card flex items-center gap-3.5 p-[18px] flex-1 min-w-[200px]">
      <div
        className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
        style={{ background: `${accent}14`, color: accent }}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-xs text-muted font-medium">{title}</div>
        <div className="text-xl font-bold text-ink truncate">{value}</div>
        {subtitle && <div className="text-[11px] text-muted/80">{subtitle}</div>}
      </div>
    </div>
  );
}
