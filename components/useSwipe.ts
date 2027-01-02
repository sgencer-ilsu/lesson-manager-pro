"use client";

import { useRef, useState } from "react";
import type { CSSProperties, TouchEvent } from "react";

/** Dokunmatik ekranda parmakla yana kaydırma. Dikey kaydırma tarayıcıya
 *  bırakılır; hareket belirgin biçimde yataysa içerik parmağı izler ve
 *  bırakınca onSwipe çağrılır (1 = sonraki, -1 = önceki). */
export function useSwipe(onSwipe?: (dir: 1 | -1) => void) {
  const ref = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null);
  const [dx, setDx] = useState(0);

  const handlers = {
    onTouchStart(e: TouchEvent) {
      if (!onSwipe || e.touches.length !== 1) return;
      ref.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, horizontal: null };
    },
    onTouchMove(e: TouchEvent) {
      const st = ref.current;
      if (!st) return;
      const mx = e.touches[0].clientX - st.x;
      const my = e.touches[0].clientY - st.y;
      if (st.horizontal === null && (Math.abs(mx) > 10 || Math.abs(my) > 10)) st.horizontal = Math.abs(mx) > Math.abs(my) * 1.5;
      if (st.horizontal) setDx(mx);
    },
    onTouchEnd(e: TouchEvent) {
      const st = ref.current;
      ref.current = null;
      setDx(0);
      if (!st || !st.horizontal || !onSwipe) return;
      const mx = e.changedTouches[0].clientX - st.x;
      if (Math.abs(mx) >= 60) onSwipe(mx < 0 ? 1 : -1);
    },
    onTouchCancel() {
      ref.current = null;
      setDx(0);
    },
  };

  const style: CSSProperties = {
    touchAction: onSwipe ? "pan-y" : undefined,
    transform: dx ? `translateX(${Math.max(-90, Math.min(90, dx * 0.4))}px)` : undefined,
    opacity: dx ? 1 - Math.min(0.35, Math.abs(dx) / 500) : undefined,
    transition: dx ? "none" : "transform 0.18s ease, opacity 0.18s ease",
  };

  return { handlers, style };
}
