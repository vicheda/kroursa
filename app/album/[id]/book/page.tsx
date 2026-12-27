"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { db } from "../../../../lib/db";
import { callApi } from "../../../../lib/api";
import { OUTDATED_DB } from "../../../../lib/config.js";
import { DEFAULTS, LIMITS, MIN_DPI, sizeOf } from "../../../../lib/layout.js";
import { lowDpi, normalize, photoIds, takeText, trackHidden } from "../../../../lib/pages.js";
import { PAGE_CSS } from "../../../../lib/render.js";
import { Empty, Loading, Next, Steps } from "../../../ui";
import Editor from "./editor";
import BookSize from "./size";
import Preview from "./preview";
import SignIn from "../../../signin";

const PROBLEMS: Record<string, string> = {
  removed: "A photo on these pages has been deleted. Remove or swap it, then export.",
  overflow: "Some text doesn’t fit its box. Make the box bigger or shorten the words, then export.",
  setup: "The export hit a setup problem. The worker’s terminal has the details.",
  other: "The export failed. The worker’s terminal has the details.",
};

export default function Book() {
  const { id } = useParams<{ id: string }>();
  const [book, setBook] = useState<any>(), [msg, setMsg] = useState(""), [signedOut, setSignedOut] = useState(false), [busy, setBusy] = useState(false);
  const [bleed, setBleed] = useState(String(DEFAULTS.bleed)), [margin, setMargin] = useState(String(DEFAULTS.margin));
  const [trim, setTrim] = useState({ w: DEFAULTS.width, h: DEFAULTS.height });
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null), [mode, setMode] = useState("edit");
  useEffect(() => { const m = new URLSearchParams(location.search).get("mode"); if (m === "preview" || m === "export") setMode(m); }, []);
  const go = (m: string) => { setMode(m); window.history.replaceState(null, "", `?mode=${m}`); scrollTo(0, 0); };
  // The organizer's working copy, its undo history, and whether it has been saved.
  const [draft, setDraft] = useState<any>(null), [history, setHistory] = useState<{ past: any[]; future: any[]; group?: string }>({ past: [], future: [] });
  const [unsaved, setUnsaved] = useState(false), version = useRef(0), saved = useRef(0), saving = useRef(false);

  const load = useCallback(async () => {
    try { setBook(await callApi({ action: "book", album: id })); setMsg(""); }
    catch (e: any) { setMsg(e.message); }
  }, [id]);
  useEffect(() => {
    const s = db.auth.onAuthStateChange((_, x) => { setSignedOut(!x); setTimeout(load); });
    return () => s.data.subscription.unsubscribe();
  }, [load]);
  useEffect(() => {
    if (book?.layout) { setBleed(String(book.layout.bleed)); setMargin(String(book.layout.margin)); setTrim(sizeOf(book.layout)); }
  }, [book?.made_at]);
  const exporting = book?.pdf_status === "queued" || book?.pdf_status === "working";
  // Pick up other people's caption edits, and export progress.
  const open = !!book;
  useEffect(() => {
    if (!open) return;
    const t = setInterval(load, exporting ? 4000 : 10000);
    return () => clearInterval(t);
  }, [open, exporting, load]);

  async function act(work: () => Promise<unknown>) {
    setBusy(true); setMsg("");
    try { await work(); await load(); }
    catch (e: any) { setMsg(e.message); }
    setBusy(false);
  }
  useEffect(() => {
    if (!book?.layout) return setDraft(null);
    const fresh = normalize(book.layout);
    // With changes still to save, only take other people's new wording.
    setDraft((d: any) => d && version.current !== saved.current ? takeText(d, fresh) : fresh);
  }, [JSON.stringify(book?.layout)]); // new comments change the pages without a save

  const save = useCallback(async (next: any) => {
    if (saving.current) return;
    saving.current = true;
    const sending = version.current;
    const { error } = await db.rpc("save_pages", { p_album: id, p_layout: next });
    saving.current = false;
    if (error) return setMsg(error.code === "PGRST202" ? OUTDATED_DB : "Your last change isn’t saved. Change something to try again.");
    saved.current = sending;
    setMsg("");
    if (version.current === sending) { setUnsaved(false); await load(); }
    else setDraft((d: any) => ({ ...d })); // more changes arrived meanwhile
  }, [id, load]);
  useEffect(() => {
    if (!draft || version.current === saved.current) return;
    const t = setTimeout(() => save(draft), 700);
    return () => clearTimeout(t);
  }, [draft, save]);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const apply = (next: any) => { version.current++; setUnsaved(true); setDraft(next); };
  // Changes with the same group (one drag, one slider) undo together.
  const change = (next: any, group?: string) => {
    setHistory(h => group && h.group === group ? { ...h, future: [] } : { past: [...h.past.slice(-99), draft], future: [], group });
    apply(trackHidden(draft, next));
  };
  const step = (from: "past" | "future") => {
    const next = history[from].at(-1);
    if (!next) return;
    const to = from === "past" ? "future" : "past";
    setHistory({ ...history, [from]: history[from].slice(0, -1), [to]: [...history[to], draft], group: undefined });
    apply(takeText(next, draft)); // undo arranges, it doesn't bring back old wording
  };

  const make = () => (!layout || confirm("Making the layout again replaces your arrangement with a new one. Continue?")) && act(async () => {
    await callApi({ action: "layout", album: id, settings: { bleed, margin, width: trim.w, height: trim.h } });
    version.current = saved.current = 0; setUnsaved(false); setDraft(null); setHistory({ past: [], future: [] });
  });
  const exportPdf = () => act(async () => {
    const { error } = await db.rpc("request_pdf", { p_album: id });
    if (error) throw new Error("Couldn’t start the export. Try again.");
  });

  const layout = book?.layout;
  // The pages with the caption being typed, so they change as you type.
  const shown = useMemo(() => {
    const base = book?.owner ? draft : layout && normalize(layout);
    if (!base || !edit) return base;
    return takeText(base, { pages: [{ elements: [{ type: "comment", comment: edit.id, text: edit.text }] }] });
  }, [book?.owner, draft, layout, edit]);

  const openCaption = (comment: string) => {
    const found = shown.pages.flatMap((p: any) => p.elements).find((e: any) => e.comment === comment);
    setEdit({ id: comment, text: found?.text ?? "" });
  };
  const saveCaption = (text: string) => act(async () => {
    const { error } = await db.rpc("edit_caption", { p_album: id, p_comment: edit!.id, p_text: text });
    if (error) throw new Error("Couldn’t save your caption. Try again.");
    await load(); // before closing the editor, so the old wording doesn't flash back
    setEdit(null);
  });

  const info = useMemo(() => {
    if (!shown) return null;
    const thumbs = new Map<string, string>(book.photos.map((p: any) => [p.id, p.thumb]));
    const used = photoIds(shown), missing = new Set<string>(used.filter((x: any) => !thumbs.has(x)) as string[]);
    return { thumbs, missing, mine: new Set<string>(book.mine), src: (x: string) => thumbs.get(x) ?? "",
      low: lowDpi(shown, MIN_DPI),
      // Layouts made before caption editing don't record which comment is which.
      old: shown.pages.some((p: any) => p.elements.some((e: any) => e.type === "comment" && !e.comment)) };
  }, [book, shown]);

  const setting = (label: string, value: string, set: (v: string) => void, [min, max]: number[]) =>
    <label>{label} (in) <input type="number" step="0.025" min={min} max={max} value={value} onChange={e => set(e.target.value)} /></label>;

  const owner = !!book?.owner, view = owner ? mode : "preview";
  const printSettings = <details className="print-settings"><summary>Print settings</summary>
    <p className="row">{setting("Bleed", bleed, setBleed, LIMITS.bleed)}{setting("Margin", margin, setMargin, LIMITS.margin)}</p>
    {layout && <button className="ghost" onClick={make} disabled={busy}>Make the layout again</button>}
    <p className="hint">Ask your printer which sizes, bleed and margin they can print.</p></details>;

  return <main className={`book${info ? " sided" : ""}`}><style>{PAGE_CSS}</style>
    <a className="back" href={`/album/${id}`}>← Back to the photos</a>
    {owner && <Steps album={id} current={{ edit: 2, preview: 3, export: 4 }[view as "edit"] ?? 2} />}
    {book && !info && <h1>{book.title}</h1>}
    {/* Once there are pages, the title and next step go in the bar down the left. */}
    {info && <aside className="side" aria-label="About this book">
      <h1>{book.title}</h1>
      {view === "edit" && <Next title={unsaved ? "Saving…" : "All changes saved."}>
        <button onClick={() => go("preview")}>Next: preview</button></Next>}
      {view === "preview" && (owner
        ? <Next title="Leaf through it. Happy?"><button className="ghost" onClick={() => go("edit")}>Keep editing</button><button onClick={() => go("export")}>Next: export</button></Next>
        : <p className="hint">Your captions are highlighted. Tap one to change its wording in the book.</p>)}
    </aside>}
    {signedOut && <SignIn why="Sign in to see the book." />}
    {msg && book && <p className="banner" role="alert">{msg}</p>}
    {!book && !signedOut && (msg ? <Empty title="We couldn’t open the book"><p>{msg}</p><button onClick={() => { setMsg(""); load(); }}>Try again</button></Empty> : <Loading screen what="Opening the book" />)}

    {book && !layout && (owner
      ? <Empty title="Ready to make your book?">
          {book.photos.length ? <><p>We’ll arrange your {book.photos.length} photo{book.photos.length === 1 ? "" : "s"} by date, with everyone’s comments as captions. You can change anything afterwards.</p>
              <BookSize w={trim.w} h={trim.h} onChange={(w, h) => setTrim({ w, h })} />
              <p><button onClick={make} disabled={busy}>{busy ? "Arranging…" : "Make layout"}</button></p></>
            : <><p>Add a few photos first.</p><a className="button" href={`/album/${id}`}>Add photos</a></>}
          {book.processing > 0 && <p className="hint">{book.processing} photo(s) are still being prepared.</p>}
          {printSettings}
        </Empty>
      : <Empty title="No book yet"><p>The organizer hasn’t laid it out. Keep adding photos and memories in the meantime.</p><a className="button" href={`/album/${id}`}>Back to the photos</a></Empty>)}

    {info && <>
      {info.old && <p className="banner">Some captions are from before caption editing. {owner ? "Make the layout again (Export → Print settings) to edit them." : "Ask the organizer to make the layout again."}</p>}
      {owner && info.missing.size > 0 && <p className="banner" role="alert">{info.missing.size} photo(s) on these pages have been deleted. Remove or swap them before exporting.</p>}

      {view === "edit" && <Editor layout={shown} photos={book.photos} mine={info.mine} missing={info.missing} src={info.src} change={change}
          undo={() => step("past")} redo={() => step("future")} canUndo={!edit && history.past.length > 0} canRedo={!edit && history.future.length > 0} editCaption={openCaption} />}

      {view === "preview" && <Preview layout={shown} src={info.src} mine={info.mine} missing={info.missing} onCaption={openCaption} />}

      {view === "export" && <section className="card">
        <h2>Export for print</h2>
        <p>{shown.pages.length} pages, {sizeOf(shown).w} × {sizeOf(shown).h} in, as a PDF made from your original photos.</p>
        {info.low.length > 0 && <details className="warn"><summary>{info.low.length} photo(s) may print blurry (under {MIN_DPI} DPI)</summary>
          {info.low.map((w: any) => <p key={w.element}>Page {w.page}: {w.dpi} DPI. Make the photo smaller on that page to sharpen it.</p>)}</details>}
        {book.pdf_status === "failed" && <p className="banner" role="alert">{PROBLEMS[book.pdf_problem] ?? PROBLEMS.other}</p>}
        {(book.pdf_status === "queued" || book.pdf_status === "working") && <Loading what={book.pdf_status === "queued" ? "Waiting for the worker. If this doesn’t change, check that it is running." : "Making the PDF. Large books take a few minutes."} />}
        {book.pdf && !unsaved ? <><p className="success">Your book is ready.</p><a className="button wide" href={book.pdf}>Download PDF</a></>
          : <button className="wide" onClick={exportPdf} disabled={busy || unsaved || exporting || info.missing.size > 0 || !!edit}>Export PDF</button>}
        {printSettings}
      </section>}
    </>}

    {edit && <form className="editor" onSubmit={e => { e.preventDefault(); saveCaption(edit.text); }}>
      <label htmlFor="caption">Your caption in the book. The comment on the album stays as you posted it.</label>
      <textarea id="caption" autoFocus rows={3} maxLength={1000} value={edit.text} onChange={e => setEdit({ ...edit, text: e.target.value.replace(/\n/g, " ") })} />
      <p className="row"><button disabled={busy || !edit.text.trim()}>Save</button>
        <button type="button" className="ghost" onClick={() => setEdit(null)}>Cancel</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => saveCaption("")}>Use my original comment</button></p>
    </form>}
  </main>;
}
