"use client";
import { useEffect, useRef } from "react";

const STEPS = ["Create album", "Add photos", "Edit", "Preview", "Export"];

// Where the organizer is, and what comes after.
export function Steps({ album, current }: { album?: string; current: number }) {
  const href = (i: number) => !album || i === 0 ? "/books" : i === 1 ? `/album/${album}` : `/album/${album}/book?mode=${STEPS[i].toLowerCase()}`;
  return <nav aria-label="Steps to your book"><ol className="steps">{STEPS.map((s, i) =>
    <li key={s} className={i < current ? "done" : i === current ? "now" : ""}>
      {album ? <a href={href(i)} aria-current={i === current ? "step" : undefined}><span className="dot">{i < current ? "✓" : i + 1}</span>{s}</a>
        : <span aria-current={i === current ? "step" : undefined}><span className="dot">{i + 1}</span>{s}</span>}</li>)}</ol></nav>;
}

export function Next({ title, children }: { title: string; children?: React.ReactNode }) {
  return <aside className="next" aria-label="Next step"><p>{title}</p><div>{children}</div></aside>;
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{children}</div>;
}

// `screen` centres it in the window, for when a whole page is still opening.
export function Loading({ what, screen }: { what: string; screen?: boolean }) {
  return <div className={screen ? "empty screen" : "empty"} role="status"><div className="pulse" aria-hidden="true" /><p>{what}</p></div>;
}

// A dialog over the page. Escape or the cross in its corner closes it.
export function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal(); }, []);
  return <dialog ref={ref} className="modal" aria-label={label} onClose={onClose}>{children}
    <button type="button" className="close" aria-label="Close" title="Close" onClick={() => ref.current!.close()}>×</button></dialog>;
}

export function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  return <dialog ref={ref} className="lightbox" onClose={onClose} onClick={onClose}>
    <img src={src} alt="Photo, full size" /><button autoFocus className="x" aria-label="Close" title="Close">×</button></dialog>;
}
