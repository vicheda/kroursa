"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { dayOf, sizeOf } from "../../../../lib/layout.js";
import { addPhotoDate, appendPhotos, arrange, cropSide, dayLabel, defaultLayout, followPhoto, keepOnPage, panPicture, pictureOf, resizeBook, resizeCorner, snap, zoomPicture, spreads, templateOptions } from "../../../../lib/pages.js";
import { Sheet } from "./sheet";
import BookSize from "./size";

const NAMES: Record<string, string> = { photo: "Photo", comment: "Comment", date: "Date", title: "Title", text: "Text" };
const GRIPS = [["nw", "top left"], ["ne", "top right"], ["sw", "bottom left"], ["se", "bottom right"], ["n", "top"], ["s", "bottom"], ["w", "left"], ["e", "right"]];
const SIZES: Record<string, number> = { title: 28, date: 11, comment: 10, text: 12 };
// Keeps what is being typed until it is a usable size, so "1" on the way to "14" isn't replaced.
function TextSize({ value, onSize, onAuto }: { value: string; onSize: (n: number) => void; onAuto: () => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return <><label>Font size <input type="number" min={7} max={72} placeholder="Auto" value={typed ?? value}
    onChange={e => { const t = e.target.value; setTyped(t); if (+t >= 7 && +t <= 72) onSize(+t); else if (!t) onAuto(); }}
    onBlur={() => { if (typed && !(+typed >= 7 && +typed <= 72)) onSize(Math.min(72, Math.max(7, +typed || 7))); setTyped(null); }} /></label>
    <p className="hint">{value ? <>7 to 72 pt. <button type="button" className="link" onClick={() => { setTyped(null); onAuto(); }}>Fit to box instead</button></>
      : "Auto: the words size to fit the box. Type a number to fix the size."}</p></>;
}
const newId = () => Math.random().toString(36).slice(2, 10);

type Props = { layout: any; photos: any[]; mine: Set<string>; missing: Set<string>; src: (id: string) => string;
  change: (layout: any, group?: string) => void; undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; editCaption: (comment: string) => void };

export default function Editor({ layout, photos, mine, missing, src, change, undo, redo, canUndo, canRedo, editCaption }: Props) {
  const [at, setAt] = useState(0), [picked, setPicked] = useState<string | null>(null), [guides, setGuides] = useState(false), [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null), [lifted, setLifted] = useState(false);
  const [cropping, setCropping] = useState<string | null>(null);
  const gesture = useRef<any>(null);
  const n = Math.min(at, layout.pages.length - 1), page = layout.pages[n];
  const el = page.elements.find((e: any) => e.id === picked);
  const inCrop = el?.type === "photo" && !el.locked && cropping === el.id;
  const startCrop = (i: number, e: any) => { if (e.type === "photo" && !e.locked) { setAt(i); setPicked(e.id); setCropping(e.id); } };
  const size = sizeOf(layout);
  const across = (v: number) => `${v / size.w * 100}%`, down_ = (v: number) => `${v / size.h * 100}%`;
  const box = (e: any) => ({ left: across(e.x), top: down_(e.y), width: across(e.w), height: down_(e.h) });
  const count = page.elements.filter((e: any) => e.type === "photo").length;
  const used = new Set<string>(layout.pages.flatMap((p: any) => p.elements.map((e: any) => e.photo).filter(Boolean)));
  const templates = useMemo(() => templateOptions(page, photos, used, layout.margin, sizeOf(layout)), [page, photos, layout]);

  const setPage = (next: any, group?: string) => change({ ...layout, pages: layout.pages.map((p: any, i: number) => i === n ? next : p) }, group);
  const patch = (id: string, values: object, group?: string) => {
    const before = page.elements.find((e: any) => e.id === id), after = { ...before, ...values };
    const elements = page.elements.map((e: any) => e.id === id ? after : e);
    setPage({ ...page, elements: before.type === "photo" ? followPhoto(elements, before, after) : elements }, group);
  };
  // A photo's own date goes when the photo does.
  const remove = (id: string) => { setPage({ ...page, elements: page.elements.filter((e: any) => e.id !== id && e.of !== id) }); setPicked(null); };
  const takenOn = (photo: string) => { const day = dayOf(photos.find(p => p.id === photo)?.taken_at); return day && dayLabel(day); };
  const ownDate = el?.type === "photo" ? page.elements.find((e: any) => e.of === el.id) : undefined;
  const add = (e: any) => { const id = newId(); setPage({ ...page, elements: [...page.elements, { id, ...e }] }); setPicked(id); };

  // Choosing a photo replaces the selected one, or adds another to the page and rearranges.
  const choose = (p: any) => {
    const pixels = { w: p.width, h: p.height };
    if (el?.type === "photo") {
      const day = takenOn(p.id); // its date, if shown, changes with it
      return setPage({ ...page, elements: page.elements.flatMap((e: any) => e.id === el.id ? [{ ...e, photo: p.id, size: pixels, crop: undefined }]
        : e.of !== el.id ? [e] : day ? [{ ...e, text: day }] : []) });
    }
    const next = { ...page, elements: [...page.elements, { id: newId(), type: "photo", photo: p.id, size: pixels, x: layout.margin, y: layout.margin, w: 3, h: 3 }] };
    setPage(arrange(next, defaultLayout(count + 1), layout.margin, size));
  };

  const down = (e: React.PointerEvent, pageIndex: number, target: any, mode: string) => {
    e.stopPropagation();
    setAt(pageIndex); setPicked(target.id);
    if (target.id !== cropping) setCropping(null);
    if (target.locked) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const overlay = (e.currentTarget as HTMLElement).closest(".handles")!.getBoundingClientRect();
    gesture.current = { id: target.id, mode, from: target, x: e.clientX, y: e.clientY, inch: size.w / overlay.width,
      middle: { x: overlay.left + (target.x + target.w / 2) / size.w * overlay.width, y: overlay.top + (target.y + target.h / 2) / size.w * overlay.width }, key: `${target.id}-${Date.now()}` };
  };
  const move = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const dx = (e.clientX - g.x) * g.inch, dy = (e.clientY - g.y) * g.inch, f = g.from;
    if (Math.abs(dx) + Math.abs(dy) < 0.02) return;
    setLifted(true);
    const [kind, where] = g.mode.split(":");
    let next: any;
    if (kind === "side") next = cropSide(f, where, dx, dy, layout.bleed, size);
    else if (kind === "corner") next = resizeCorner(f, where, dx, dy, layout.bleed, size);
    else if (kind === "pan") next = panPicture(f, dx, dy);
    else if (kind === "zoom") {
      // How far the pointer is from the middle of the frame, compared with where it started.
      const far = (x: number, y: number) => Math.hypot(x - g.middle.x, y - g.middle.y);
      next = zoomPicture(f, far(e.clientX, e.clientY) / Math.max(far(g.x, g.y), 1));
    } else next = keepOnPage(snap({ x: f.x + dx, y: f.y + dy, w: f.w, h: f.h }, layout.margin, undefined, size), layout.bleed, size);
    // Resizing a text box makes its words follow the box, unless a size was typed in.
    if (f.type !== "photo" && f.fit !== false && (kind === "side" || kind === "corner")) next = { ...next, fit: true };
    patch(g.id, next, g.key);
  };
  const up = () => { gesture.current = null; setLifted(false); };

  const keys = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).matches?.("input,textarea,select")) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if (!el || el.locked) return;
    if (inCrop && (e.key === "Escape" || e.key === "Enter")) { e.preventDefault(); return setCropping(null); }
    const step = e.shiftKey ? 0.25 : 0.02;
    const by: Record<string, number[]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (by[e.key]) { e.preventDefault(); if (inCrop) return patch(el.id, panPicture(el, by[e.key][0], by[e.key][1]), `${el.id}-pan`); patch(el.id, keepOnPage({ x: el.x + by[e.key][0], y: el.y + by[e.key][1], w: el.w, h: el.h }, layout.bleed, size), `${el.id}-keys`); }
    if (!inCrop && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); remove(el.id); }
  };

  // On the window, so undo still works after the selected object has been removed.
  useEffect(() => {
    addEventListener("keydown", keys);
    return () => removeEventListener("keydown", keys);
  });

  const show = (i: number) => { setAt(i); setPicked(null); setCropping(null); };
  const movePage = (from: number, to: number) => {
    if (from < 1 || to < 1 || to >= layout.pages.length || from === to) return;
    const pages = [...layout.pages];
    pages.splice(to, 0, ...pages.splice(from, 1));
    change({ ...layout, pages }); show(to);
  };
  const onPage = new Set(layout.pages.flatMap((p: any) => p.elements.map((e: any) => e.photo ?? e.comment)));
  // Comments on this page's photos that aren't on this page. One placed elsewhere (a photo's comment stays
  // behind when the photo is added here) moves over, unless it is locked there.
  const here = new Set(page.elements.map((e: any) => e.photo).filter(Boolean));
  const placed = new Map<string, { page: number; locked?: boolean }>(layout.pages.flatMap((p: any, i: number) =>
    p.elements.filter((e: any) => e.comment).map((e: any) => [e.comment, { page: i, locked: e.locked }])));
  const spare = photos.filter(p => here.has(p.id)).flatMap(p => p.captions)
    .filter((c: any) => placed.get(c.id)?.page !== n && !placed.get(c.id)?.locked);
  const addComment = (c: any) => {
    const id = newId(), box = { x: layout.margin, y: size.h - 1.5, w: size.w - 2 * layout.margin, h: 0.6 };
    change({ ...layout, pages: layout.pages.map((p: any, i: number) => {
      const rest = p.elements.filter((e: any) => e.comment !== c.id);
      return i === n ? { ...p, elements: [...rest, { id, type: "comment", comment: c.id, name: c.name, text: c.text, ...box }] } : { ...p, elements: rest };
    }) });
    setPicked(id);
  };
  const all = spreads(layout.pages.length); // the strip below still shows facing pages together

  // The page being edited, with a handle over each object.
  const leaf = (i: number) => {
    const p = layout.pages[i], active = i === n;
    return <section key={i} className={`leaf only${active ? " active" : ""}`} data-page={i + 1} aria-label={`Page ${i + 1}${active ? ", selected" : ""}`}
      onPointerDown={() => show(i)}>
      <Sheet layout={layout} page={p} src={src} options={{ missing, guides }}>
        <div className="handles">
          {active && inCrop && (() => { const whole = pictureOf(el); return <div className="whole" aria-hidden="true"
            style={box(whole)}
            onPointerDown={ev => down(ev, i, el, "pan")} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <img src={src(el.photo)} alt="" draggable={false} />
            {["nw", "ne", "sw", "se"].map(c => <span key={c} className={`grip zoom ${c}`} aria-label={`Zoom picture ${c}`}
              onPointerDown={ev => down(ev, i, el, "zoom:" + c)} onPointerMove={ev => { ev.stopPropagation(); move(ev); }} onPointerUp={up} />)}
          </div>; })()}
          {p.elements.map((e: any) => { const on = active && e.id === picked, crop = on && inCrop; return <div key={e.id} tabIndex={0} role="button"
            aria-label={`${NAMES[e.type]}${e.name ? ` by ${e.name}` : ""}`} aria-pressed={on}
            className={`handle${on ? " on" : ""}${crop ? " cropping" : ""}${e.locked ? " locked" : ""}${lifted && e.id === picked && !crop ? " lifted" : ""}`}
            style={box(e)}
            onPointerDown={ev => { ev.currentTarget.focus(); down(ev, i, e, crop ? "pan" : "move"); }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            onKeyDown={ev => { if (ev.key === "Enter" && !inCrop) { setAt(i); setPicked(e.id); } }}
            onDoubleClick={() => { if (crop) setCropping(null); else if (e.type === "photo") startCrop(i, e); else if (mine.has(e.comment)) editCaption(e.comment); }}>
            {on && !e.locked && GRIPS.filter(([g]) => !crop || g.length === 1).map(([g, label]) => {
              const side = g.length === 1, mode = `${side ? "side" : "corner"}:${g}`;
              return <span key={g} className={`grip ${side ? "dash " : ""}${g}`} aria-label={`${side && e.type === "photo" ? "Crop" : "Resize"} ${label}`}
                onPointerDown={ev => down(ev, i, e, mode)} onPointerMove={ev => { ev.stopPropagation(); move(ev); }} onPointerUp={up}
                onDoubleClick={ev => ev.stopPropagation()} />;
            })}
          </div>; })}
        </div>
      </Sheet>
    </section>;
  };

  const unused = photos.filter(p => !used.has(p.id)).length;
  const addUnused = () => { change(appendPhotos(layout, photos)); show(layout.pages.length); };

  return <div className="editorwrap">
    {unused > 0 && <p className="banner row">{unused} photo{unused === 1 ? " isn’t" : "s aren’t"} in the book yet.
      <button onClick={addUnused}>Add on new page{unused === 1 ? "" : "s"}</button></p>}
    <BookSize w={size.w} h={size.h} onChange={(w, h) => change(resizeBook(layout, w, h))} />
    <div className="toolbar">
      <button className="ghost" onClick={undo} disabled={!canUndo}>Undo</button><button className="ghost" onClick={redo} disabled={!canRedo}>Redo</button>
      <button className="ghost" onClick={() => add({ type: "text", text: "Your text", x: (size.w - 4) / 2, y: size.h * 0.47, w: 4, h: 0.5, fit: true })}>Add text</button>
      {page.day && !page.elements.some((e: any) => e.type === "date" && !e.of) &&
        <button className="ghost" onClick={() => add({ type: "date", text: dayLabel(page.day), x: layout.margin, y: layout.margin, w: size.w - 2 * layout.margin, h: 0.25, fontSize: 11 })}>Add date</button>}
      <select aria-label="Add a comment" value="" disabled={!spare.length} onChange={e => addComment(spare.find((c: any) => c.id === e.target.value))}>
        <option value="">{spare.length ? "Add a comment…" : "No comments to add to this page"}</option>{spare.map((c: any) => <option key={c.id} value={c.id}>{c.name}: {c.text.slice(0, 40)}{placed.has(c.id) ? ` (move from page ${placed.get(c.id)!.page + 1})` : ""}</option>)}</select>
      <label className="check"><input type="checkbox" checked={guides} onChange={e => setGuides(e.target.checked)} /> Margin guides</label>
    </div>

    <div className="work">
      <div className="desk">
        <div className="spread canvas" style={{ "--ratio": size.w / size.h } as React.CSSProperties}>{leaf(n)}</div>
        <div className="turner">
          <button className="ghost" aria-label="Previous page" disabled={n === 0} onClick={() => show(n - 1)}>‹</button>
          <span>Editing page {n + 1} of {layout.pages.length}</span>
          <button className="ghost" aria-label="Next page" disabled={n === layout.pages.length - 1} onClick={() => show(n + 1)}>›</button>
        </div>
      </div>

      <aside className="panel">
        {el && <div className="selection">
          <h3>{NAMES[el.type]}{el.name ? ` by ${el.name}` : ""}</h3>
          {el.type === "photo" && !el.locked && <><button onClick={() => setCropping(inCrop ? null : el.id)}>{inCrop ? "Done cropping" : "Crop photo"}</button>
            <p className="hint">{inCrop ? "Drag the picture to move it. Pull its corner dots to enlarge it." : "Corners resize. Side dashes crop. Double-click to move the picture inside its frame."}</p></>}
          {el.type === "photo" && !el.locked && (ownDate
            ? <button className="ghost" onClick={() => setPage({ ...page, elements: page.elements.filter((e: any) => e.id !== ownDate.id) })}>Remove date taken</button>
            : takenOn(el.photo)
              ? <button className="ghost" onClick={() => setPage(addPhotoDate(page, el.id, takenOn(el.photo), newId(), layout.bleed, size))}>Add date taken</button>
              : <p className="hint">This photo has no capture date.</p>)}
          {/* Saved with the book, so the preview and the PDF follow it. */}
          {el.type === "comment" && <label className="check"><input type="checkbox" checked={!!layout.names} onChange={e => change({ ...layout, names: e.target.checked })} /> Show who commented</label>}
          <p className="row"><button className="ghost" onClick={() => patch(el.id, { locked: !el.locked })}>{el.locked ? "Unlock" : "Lock"}</button>
            <button className="ghost" onClick={() => setPage({ ...page, elements: [...page.elements.filter((e: any) => e.id !== el.id), el] })}>Bring to front</button></p>
          {el.type !== "photo" && !el.locked && <>
            <TextSize key={el.id} value={el.fit ? "" : String(el.fontSize ?? SIZES[el.type] ?? 10)}
              onSize={n => patch(el.id, { fontSize: n, fit: false }, `${el.id}-size`)} onAuto={() => patch(el.id, { fit: true }, `${el.id}-size`)} />
            {el.type !== "comment" && <label>Words<textarea rows={3} maxLength={1000} value={el.text} onChange={e => patch(el.id, { text: e.target.value }, `${el.id}-text`)} /></label>}
            {el.type === "comment" && mine.has(el.comment) && <button onClick={() => editCaption(el.comment)}>Edit comment</button>}
            {el.type === "comment" && !mine.has(el.comment) && <p className="hint">Only {el.name} can change these words.</p>}
            <label>Align <select value={el.align ?? "center"} onChange={e => patch(el.id, { align: e.target.value })}><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></select></label>
          </>}
        </div>}
        {!el && templates.length > 0 && <><h3>Page layouts</h3>
          <div className="templates">{templates.map((t: any) => <button key={`${t.name}-${t.count}`} disabled={page.elements.some((e: any) => e.type === "photo" && e.locked)}
            aria-label={`${t.name}, ${t.count} photo${t.count === 1 ? "" : "s"}`} onClick={() => setPage(t.page)}>
            <Sheet layout={layout} page={t.page} src={src} options={{ missing }} /><span aria-hidden="true">{t.name}</span></button>)}</div></>}
        <h3>{el?.type === "photo" ? "Swap with" : "Add a photo to this page"}</h3>
        {photos.length ? <div className="tray">{photos.map((p, i) => <button key={p.id} className={onPage.has(p.id) ? "used" : ""} disabled={el?.locked}
          aria-label={`Photo ${i + 1}${onPage.has(p.id) ? ", already in the book" : ""}`} onClick={() => choose(p)}><img src={p.thumb} alt="" loading="lazy" /></button>)}</div>
          : <p className="hint">No photos yet. Add some on the album page.</p>}
      </aside>
    </div>

    <div className="pagebar">
      <button className="ghost" onClick={() => movePage(n, n - 1)} disabled={n < 2} aria-label="Move page earlier">← Move</button>
      <button className="ghost" onClick={() => movePage(n, n + 1)} disabled={n < 1 || n >= layout.pages.length - 1} aria-label="Move page later">Move →</button>
      <button className="ghost" onClick={() => { change({ ...layout, pages: [...layout.pages.slice(0, n + 1), { day: page.day, elements: [] }, ...layout.pages.slice(n + 1)] }); show(n + 1); }}>Add page</button>
      <button className="ghost" disabled={n === 0 || page.elements.some((e: any) => e.locked)} onClick={() => { change({ ...layout, pages: layout.pages.filter((_: any, i: number) => i !== n) }); show(n - 1); }}>Delete page</button>
    </div>
    <div className="strip">{all.map((pair: (number | null)[], k: number) => <div key={k} className="pair">{pair.map((i, side) => i === null ? <div key={`blank${side}`} className="thumb none" /> :
      <div key={i} id={`page-${i + 1}`} className={`thumb${i === n ? " on" : ""}${over === i && drag !== i ? " target" : ""}${drag === i ? " dragging" : ""}`} role="button" tabIndex={0}
        aria-label={`Page ${i + 1}`} draggable={i > 0} onClick={() => show(i)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(i); } }}
        onDragStart={() => setDrag(i)} onDragEnd={() => { setDrag(null); setOver(null); }} onDragOver={e => { if (drag !== null && i > 0) { e.preventDefault(); setOver(i); } }}
        onDrop={e => { e.preventDefault(); if (drag !== null) movePage(drag, i); setDrag(null); setOver(null); }}>
        <Sheet layout={layout} page={layout.pages[i]} src={src} options={{ missing }} /><span>{i + 1}</span></div>)}</div>)}</div>
  </div>;
}
