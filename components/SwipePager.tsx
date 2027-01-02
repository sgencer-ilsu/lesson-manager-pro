"use client";

import { forwardRef, useImperativeHandle, useRef } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";

export type PagerHandle = { slide: (dir: 1 | -1) => void };

/** Fotoğraf galerisi gibi sayfa geçişi: önceki / şimdiki / sonraki sayfa yan
 *  yana durur, içerik parmağı birebir izler ve bırakınca yumuşakça yerine
 *  oturur. Kaydırma sırasında React yeniden çizim yapmaz (doğrudan stil). */
const SwipePager = forwardRef<
  PagerHandle,
  {
    /** [önceki, şimdiki, sonraki] sayfaların benzersiz anahtarları */
    pageKeys: [string, string, string];
    render: (index: 0 | 1 | 2) => ReactNode;
    onCommit: (dir: 1 | -1) => void;
  }
>(function SwipePager({ pageKeys, render, onCommit }, ref) {
  const boxRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number; t: number; horizontal: boolean | null } | null>(null);
  const busy = useRef(false);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  function setX(value: string, animate: boolean) {
    const el = trackRef.current;
    if (!el) return;
    el.style.transition = animate ? "transform 300ms cubic-bezier(0.22, 0.8, 0.3, 1)" : "none";
    el.style.transform = `translate3d(${value}, 0, 0)`;
  }

  /** Yan sayfalar, ortadaki sayfayla aynı saat hizasında görünsün. */
  function syncScroll() {
    const track = trackRef.current;
    if (!track) return;
    const center = track.children[1]?.querySelector<HTMLElement>("[data-cal-scroll]");
    if (!center) return;
    track.querySelectorAll<HTMLElement>("[data-cal-scroll]").forEach((el) => {
      if (el !== center) el.scrollTop = center.scrollTop;
    });
  }

  function settle(dir: 1 | -1 | 0) {
    const el = trackRef.current;
    if (!el) return;
    busy.current = true;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.removeEventListener("transitionend", finish);
      // Sayfa değişimi ve sıfırlama aynı karede: titreme olmaz.
      if (dir !== 0) flushSync(() => onCommitRef.current(dir));
      setX("-100%", false);
      busy.current = false;
    };
    el.addEventListener("transitionend", finish);
    setTimeout(finish, 380);
    setX(dir === 1 ? "-200%" : dir === -1 ? "0%" : "-100%", true);
  }

  useImperativeHandle(ref, () => ({
    slide(dir) {
      if (busy.current) return;
      syncScroll();
      settle(dir);
    },
  }));

  return (
    <div
      ref={boxRef}
      className="overflow-hidden"
      style={{ touchAction: "pan-y" }}
      onTouchStart={(e) => {
        if (busy.current || e.touches.length !== 1) return;
        touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), horizontal: null };
      }}
      onTouchMove={(e) => {
        const st = touch.current;
        if (!st) return;
        const dx = e.touches[0].clientX - st.x;
        const dy = e.touches[0].clientY - st.y;
        if (st.horizontal === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
          st.horizontal = Math.abs(dx) > Math.abs(dy) * 1.3;
          if (st.horizontal) syncScroll();
        }
        if (st.horizontal) setX(`calc(-100% + ${dx}px)`, false);
      }}
      onTouchEnd={(e) => {
        const st = touch.current;
        touch.current = null;
        if (!st || !st.horizontal) return;
        const dx = e.changedTouches[0].clientX - st.x;
        const width = boxRef.current?.clientWidth || 320;
        const speed = Math.abs(dx) / Math.max(1, Date.now() - st.t); // px/ms
        const go = Math.abs(dx) > width * 0.22 || (Math.abs(dx) > 30 && speed > 0.45);
        settle(go ? (dx < 0 ? 1 : -1) : 0);
      }}
      onTouchCancel={() => {
        if (touch.current?.horizontal) settle(0);
        touch.current = null;
      }}
    >
      <div ref={trackRef} className="flex items-start will-change-transform" style={{ transform: "translate3d(-100%, 0, 0)" }}>
        {pageKeys.map((k, i) => (
          <div key={k} className="w-full shrink-0 grow-0 basis-full min-w-0" style={i === 1 ? undefined : { pointerEvents: "none" }} aria-hidden={i !== 1}>
            {render(i as 0 | 1 | 2)}
          </div>
        ))}
      </div>
    </div>
  );
});

export default SwipePager;
