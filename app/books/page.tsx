"use client";
import { useEffect, useState } from "react";
import { db } from "../../lib/db";
import { recentAlbums } from "../../lib/recent";
import { Loading, Steps } from "../ui";
import SignIn from "../signin";

export default function Home() {
  const [user, setUser] = useState<boolean | null>(null), [title, setTitle] = useState(""), [name, setName] = useState(""), [msg, setMsg] = useState("");
  const [allowed, setAllowed] = useState<boolean | null>(null), [busy, setBusy] = useState(false), [attempt, setAttempt] = useState(0);
  const [albums, setAlbums] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    const s = db.auth.onAuthStateChange((_, x) => { setUser(!!x); setAllowed(null); if (!x) setAlbums([]); else setTimeout(async () => {
      // The list is kept by the browser, so show only the albums this account belongs to.
      const recent = recentAlbums();
      Promise.all(recent.map(a => db.rpc("is_member", { a: a.id }))).then(r => setAlbums(recent.filter((_, i) => r[i].data === true)));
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

  return <main className="home">
    <a className="back" href="/">← Welcome page</a>
    <Steps current={0} />
    {albums.length > 0 && <section><h2>Your books</h2><ul className="shelf">{albums.map(a =>
      <li key={a.id}><a className="cover" href={`/album/${a.id}`}><span>{a.title}</span></a></li>)}</ul></section>}
    {user === null ? <Loading screen what="Opening your shelf" />
      : !user ? <SignIn why="Sign in to start a book." />
      : allowed === null ? (msg ? <div className="card"><p role="alert">{msg}</p><button onClick={() => { setMsg(""); setAttempt(a => a + 1); }}>Try again</button></div> : <Loading screen what="Checking your account" />)
      : !allowed ? <div className="card"><h2>Invited by a friend?</h2><p>Open the invite link they sent you to add your photos. To start your own albums, ask the site owner to approve your email.</p></div>
      : <form className="card" onSubmit={create}>
          <h2>Start a new book</h2>
          <label>Album title<input required maxLength={80} placeholder="Summer in Lisbon" value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label>Your name in the book<input required maxLength={40} autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></label>
          <button className="wide" disabled={busy}>{busy ? "Creating…" : "Create album"}</button>
          <p role="alert">{msg}</p>
        </form>}
  </main>;
}
