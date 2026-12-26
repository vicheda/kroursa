"use client";
import { useEffect, useState } from "react";
import { LIMITS, SIZES } from "../../../../lib/layout.js";

const preset = (w: number, h: number) => (SIZES as [number, number, string][]).find(s => s[0] === w && s[1] === h);

export default function BookSize({ w, h, onChange }: { w: number; h: number; onChange: (w: number, h: number) => void }) {
  const [custom, setCustom] = useState(false), [wide, setWide] = useState(String(w)), [tall, setTall] = useState(String(h));
  useEffect(() => { setWide(String(w)); setTall(String(h)); }, [w, h]);
  const [min, max] = LIMITS.width, fits = (n: string) => +n >= min && +n <= max;
  const side = (label: string, value: string, set: (v: string) => void) =>
    <label>{label} (in) <input type="number" step="0.25" min={min} max={max} value={value} onChange={e => set(e.target.value)} /></label>;
  return <div className="size">
    <label>Book size <select value={custom || !preset(w, h) ? "custom" : `${w}x${h}`} onChange={e => {
      if (e.target.value === "custom") return setCustom(true);
      setCustom(false);
      const [a, b] = e.target.value.split("x").map(Number);
      onChange(a, b);
    }}>
      {(SIZES as [number, number, string][]).map(([a, b, name]) => <option key={name} value={`${a}x${b}`}>{a} × {b} in, {name.toLowerCase()}</option>)}
      <option value="custom">Custom…</option>
    </select></label>
    {(custom || !preset(w, h)) && <>{side("Width", wide, setWide)}{side("Height", tall, setTall)}
      <button type="button" className="ghost" disabled={!fits(wide) || !fits(tall) || (+wide === w && +tall === h)} onClick={() => onChange(+wide, +tall)}>Apply size</button>
      <span className="hint">{min} to {max} in each way.</span></>}
  </div>;
}
