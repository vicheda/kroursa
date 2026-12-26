"use client";
import { sizeOf } from "../../../../lib/layout.js";
import { useEffect, useRef, useState } from "react";
import { spreadOf, spreads } from "../../../../lib/pages.js";
import { Sheet, useNarrow } from "./sheet";

// Leaf through the book. Arrow keys, buttons or a swipe turn the page.
export default function Preview({ layout, src, mine, missing, onCaption }: any) {
  const narrow = useNarrow(), [page, setPage] = useState(0), [turn, setTurn] = useState("");
  const all = spreads(layout.pages.length), count = layout.pages.length;
  const at = Math.min(page, count - 1), index = spreadOf(at);
  const shown: (number | null)[] = narrow ? [at] : all[index];
  const go = (by: number) => {
    const next = narrow ? at + by : all[index + by]?.find((p: number | null) => p !== null);
    if (next === undefined || next === null || next < 0 || next >= count) return;
    setTurn(by > 0 ? "forward" : "back"); setPage(next);
  };
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches?.("input,textarea,select")) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    addEventListener("keydown", keys);
    return () => removeEventListener("keydown", keys);
  });
  const swipe = useRef(0);
  const click = (e: React.SyntheticEvent) => {
    const comment = (e.target as HTMLElement).closest<HTMLElement>("[data-comment]")?.dataset.comment;
    if (comment) onCaption(comment);
  };
  const first = at === 0 || (!narrow && index === 0), last = narrow ? at === count - 1 : index === all.length - 1;

  return <div className="preview">
    <div className={`spread ${turn}`} style={{ "--ratio": sizeOf(layout).w / sizeOf(layout).h } as React.CSSProperties} key={shown.join("-")} onClick={click} onKeyDown={e => { if (e.key === "Enter") click(e); }}
      onTouchStart={e => { swipe.current = e.touches[0].clientX; }}
      onTouchEnd={e => { const dx = e.changedTouches[0].clientX - swipe.current; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); }}>
      {shown.map((p, side) => p === null ? <div key={`blank${side}`} className="leaf none" />
        : <section key={p} className={`leaf ${narrow ? "only" : side ? "right" : "left"}`} aria-label={`Page ${p + 1}`}>
            <Sheet layout={layout} page={layout.pages[p]} src={src} options={{ mine, missing }} /></section>)}
    </div>
    <div className="turner">
      <button className="ghost" onClick={() => go(-1)} disabled={first} aria-label="Previous page">‹</button>
      <span aria-live="polite">{shown.filter(p => p !== null).map(p => p! + 1).join("–")} of {count}</span>
      <button className="ghost" onClick={() => go(1)} disabled={last} aria-label="Next page">›</button>
    </div>
  </div>;
}
