"use client";
import { useEffect, useState } from "react";
import { db } from "../../lib/db";
import { forgetAlbum, recentAlbums, renameRecent } from "../../lib/recent";
import { OUTDATED_DB } from "../../lib/config.js";
import { Loading, Modal, Steps } from "../ui";
import SignIn from "../signin";

export default function Home() {
  const [user, setUser] = useState<boolean | null>(null), [title, setTitle] = useState(""), [name, setName] = useState(""), [msg, setMsg] = useState("");
  const [allowed, setAllowed] = useState<boolean | null>(null), [busy, setBusy] = useState(false), [attempt, setAttempt] = useState(0);
  const [albums, setAlbums] = useState<{ id: string; title: string; owner: boolean }[]>([]);
  // Which dialog is open: a new book, or a new title for an existing one.
  const [dialog, setDialog] = useState<"new" | { id: string; title: string } | null>(null);
  useEffect(() => {
    const s = db.auth.onAuthStateChange((_, x) => { setUser(!!x); setAllowed(null); if (!x) { setAlbums([]); setDialog(null); } else setTimeout(async () => {
      // The list is kept by the browser, so show only the albums this account belongs to.
      const recent = recentAlbums();
      Promise.all(recent.map(async a => {
        const [member, owner] = await Promise.all([db.rpc("is_member", { a: a.id }), db.rpc("is_owner", { a: a.id })]);
        return member.data === true ? { ...a, owner: owner.data === true } : null;
      })).then(r => setAlbums(r.filter(a => a !== null)));
      const { data, error } = await db.rpc("my_profile");
      if (error) return setMsg("Couldn’t check your account.");
      setMsg(""); setAllowed(data.can_create); setName(n => n || data.name || "");
    }); });
    return () => s.data.subscription.unsubscribe();
  }, [attempt]);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const { data, error } = await db.rpc("create_album", { p_title: title.trim(), p_name: name.trim() });
    if (error) { setBusy(false); return setMsg("Couldn’t create the album. Check your connection and try again."); }
    location.href = `/album/${data}`;
  }

  const open = (d: typeof dialog) => { setMsg(""); setDialog(d); };
  const failed = (error: { code: string }, what: string) => setMsg(error.code === "PGRST202" ? OUTDATED_DB : `Couldn’t ${what}. Check your connection and try again.`);

  async function rename(e: React.FormEvent) {
    e.preventDefault();
    if (typeof dialog !== "object" || !dialog) return;
    const { id } = dialog, next = dialog.title.trim();
    setBusy(true); setMsg("");
    const { error } = await db.rpc("rename_album", { p_album: id, p_title: next });
    setBusy(false);
    if (error) return failed(error, "rename the book");
    renameRecent(id, next);
    setAlbums(list => list.map(a => a.id === id ? { ...a, title: next } : a));
    setDialog(null);
  }

  async function remove(id: string, name: string) {
    if (!confirm(`Delete “${name}”? Its photos, comments and book are deleted for everyone. This can’t be undone.`)) return;
    setBusy(true); setMsg("");
    const { error } = await db.rpc("delete_album", { p_album: id });
    setBusy(false);
    if (error) return failed(error, "delete the book");
    forgetAlbum(id);
    setAlbums(list => list.filter(a => a.id !== id));
  }

  return <main className="home">
    <a className="back" href="/">← Welcome page</a>
    <Steps current={0} />
    {(albums.length > 0 || allowed) && <section><h2>Your books</h2><ul className="shelf">
      {albums.map(a => <li key={a.id}>
        <a className="cover" href={`/album/${a.id}`}><span>{a.title}</span></a>
        {a.owner && <div className="manage">
          <button type="button" aria-label={`Rename ${a.title}`} title="Rename" disabled={busy} onClick={() => open({ id: a.id, title: a.title })}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19zM14.5 6.5l3 3" /></svg></button>
          <button type="button" aria-label={`Delete ${a.title}`} title="Delete" disabled={busy} onClick={() => remove(a.id, a.title)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </div>}
      </li>)}
      {allowed && <li><button type="button" className="cover new" aria-label="Start a new book" title="Start a new book" onClick={() => open("new")}>+</button></li>}
    </ul>{!dialog && allowed !== null && <p role="alert">{msg}</p>}</section>}
    {user === null ? <Loading screen what="Opening your shelf" />
      : !user ? <SignIn why="Sign in to start a book." />
      : allowed === null ? (msg ? <div className="card"><p role="alert">{msg}</p><button onClick={() => { setMsg(""); setAttempt(a => a + 1); }}>Try again</button></div> : <Loading screen what="Checking your account" />)
      : !allowed ? <div className="card"><h2>Invited by a friend?</h2><p>Open the invite link they sent you to add your photos. To start your own albums, ask the site owner to approve your email.</p></div>
      : null}
    {dialog === "new" && <Modal label="Start a new book" onClose={() => setDialog(null)}>
      <form onSubmit={create}>
        <h2>Start a new book</h2>
        <label>Album title<input required autoFocus maxLength={80} placeholder="Summer in Lisbon" value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label>Your name in the book<input required maxLength={40} autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></label>
        <button className="wide" disabled={busy}>{busy ? "Creating…" : "Create album"}</button>
        <button type="button" className="wide ghost" onClick={() => setDialog(null)}>Cancel</button>
        <p role="alert">{msg}</p>
      </form></Modal>}
    {typeof dialog === "object" && dialog && <Modal label="Rename book" onClose={() => setDialog(null)}>
      <form onSubmit={rename}>
        <h2>Rename book</h2>
        <label>Album title<input required autoFocus maxLength={80} value={dialog.title} onChange={e => setDialog({ ...dialog, title: e.target.value })} /></label>
        <button className="wide" disabled={busy}>{busy ? "Saving…" : "Save title"}</button>
        <button type="button" className="wide ghost" onClick={() => setDialog(null)}>Cancel</button>
        <p role="alert">{msg}</p>
      </form></Modal>}
  </main>;
}
