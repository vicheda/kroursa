"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { sizeOf } from "../../../../lib/layout.js";
import { fitText, renderPage } from "../../../../lib/render.js";

// One page as it will look once trimmed, scaled to the width of its container.
export function Sheet({ layout, page, src, options, children }: any) {
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), [scale, setScale] = useState(0);
  const size = sizeOf(layout);
  const html = renderPage(layout, page, src, options);
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setScale(e.contentRect.width / (size.w * 96)));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [size.w]);
  useLayoutEffect(() => {
    const fit = () => inner.current && fitText(inner.current);
    fit();
    document.fonts?.ready.then(fit);
  });
  return <div className="sheet" ref={box} style={{ aspectRatio: `${size.w} / ${size.h}` }}>
    <div ref={inner} style={{ transform: `scale(${scale}) translate(${-layout.bleed}in, ${-layout.bleed}in)` }} dangerouslySetInnerHTML={{ __html: html }} />
    {children}
  </div>;
}

// True on screens too narrow for two pages side by side.
export function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const q = matchMedia("(max-width: 44rem)");
    const set = () => setNarrow(q.matches);
    set();
    q.addEventListener("change", set);
    return () => q.removeEventListener("change", set);
  }, []);
  return narrow;
}
