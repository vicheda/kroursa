"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { db } from "../../../lib/db";
import { callApi } from "../../../lib/api";
import { OUTDATED_DB } from "../../../lib/config.js";
import { ACCEPT } from "../../../lib/files.js";
import { googleLink, SERIES } from "../../../lib/calendar.js";
import { appendPhotos, normalize, removePhoto } from "../../../lib/pages.js";
import { SORTS, sortPhotos } from "../../../lib/sort.js";
import { forgetAlbum, rememberAlbum } from "../../../lib/recent";
import { Empty, Lightbox, Loading, Modal, Next, Steps } from "../../ui";
import SignIn from "../../signin";
import { useUploads } from "./uploads";

const PROBLEMS: Record<string, string> = {
  missing: "The file never arrived. Remove this and add the photo again.",
  unreadable: "We couldn’t read this file as a photo. Try exporting it as a JPG and adding that.",
  other: "Something went wrong preparing this photo.",
};

function status(p: any) {
  if (p.state === "uploading") return p.mine ? "Upload not finished. Add the same file again to resume." : "Still being uploaded.";
  if (p.state === "failed") return PROBLEMS[p.problem] ?? PROBLEMS.other;
  if (p.problem === "setup") return "Photo processing has a setup problem. It will keep trying.";
  if (p.problem) return "That didn’t work the first time. Trying again shortly.";
  if (p.waited > 120) return "Still waiting. The photo worker may not be running.";
  return "Preparing photo…";
}

export default function Album() {
  const { id } = useParams<{ id: string }>();
  const [feed, setFeed] = useState<any>(), [user, setUser] = useState<boolean | null>(null), [name, setName] = useState<string | null>(null);
  const [msg, setMsg] = useState(""), [fatal, setFatal] = useState(""), [open, setOpen] = useState<string | null>(null), [over, setOver] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null), [adding, setAdding] = useState("");
  const [order, setOrder] = useState(SORTS[0][0]), [by, setBy] = useState("");
  const [sharing, setSharing] = useState(false), [reminding, setReminding] = useState(false);
  const picker = useRef<HTMLInputElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const token = () => new URLSearchParams(location.search).get("invite") ?? "";
  const api = useCallback((action: string, body: object = {}) => callApi({ action, album: id, token: token(), ...body }), [id]);
  const load = useCallback(async () => {
    try {
      const f = await api("feed");
      setFeed(f); setFatal("");
      if (f.member) rememberAlbum(id, f.title);
    } catch (e: any) { setFatal(e.message); }
  }, [id, api]);
  // Many changes can arrive at once (30 friends, 500 photos): reload once.
  const reload = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(load, 400); }, [load]);
  const uploads = useUploads(api, reload);
  const run = async (q: PromiseLike<{ error: any }>) => {
    const { error } = await q;
    setMsg(!error ? "" : error.code === "PGRST202" ? OUTDATED_DB : "That didn’t save. Check your connection and try again.");
    await load();
    return !error;
  };

  // Puts one photo, with its comments, on a new page at the end of the book.
  const addToBook = async (photo: string) => {
    setAdding(photo);
    try {
      const book = await api("book");
      const layout = appendPhotos(normalize(book.layout), book.photos.filter((x: any) => x.id === photo));
      if (await run(db.rpc("save_pages", { p_album: id, p_layout: layout }))) setMsg("Added on a new page at the end of the book.");
    } catch (e: any) { setMsg(e.message); }
    setAdding("");
  };

  const removeFromBook = async (photo: string, comments: string[]) => {
    if (!confirm("Take this photo and its captions out of the book? They stay in the album.")) return;
    setAdding(photo);
    try {
      const book = await api("book");
      const layout = removePhoto(normalize(book.layout), photo, comments);
      if (await run(db.rpc("save_pages", { p_album: id, p_layout: layout }))) setMsg("Removed from the book. It’s still in the album.");
    } catch (e: any) { setMsg(e.message); }
    setAdding("");
  };

  useEffect(() => {
    const s = db.auth.onAuthStateChange((_, x) => { setUser(!!x); reload(); });
    const ch = db.channel(id).on("postgres_changes", { event: "*", schema: "public" }, reload).subscribe();
    return () => { s.data.subscription.unsubscribe(); db.removeChannel(ch); clearTimeout(timer.current); };
  }, [id, reload]);

  // Keep checking while something is processing, in case a live update is missed.
  const processing = feed?.photos.some((p: any) => p.state === "processing");
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [processing, load]);

  // Photos can be dropped anywhere on the page.
  const member = !!feed?.member;
  useEffect(() => {
    if (!member) return;
    const files = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(false); uploads.add(e.dataTransfer!.files); } };
    addEventListener("dragover", enter); addEventListener("dragleave", leave); addEventListener("drop", drop);
    return () => { removeEventListener("dragover", enter); removeEventListener("dragleave", leave); removeEventListener("drop", drop); };
  }, [member, uploads.add]);

  if (!feed) return <main className="album">{fatal
    ? <Empty title="We couldn’t open this album"><p>{fatal}</p><button onClick={() => { setFatal(""); load(); }}>Try again</button><p><a href="/books">Go to your books</a></p></Empty>
    : <Loading screen what="Opening the album" />}</main>;

  const queued = new Set(uploads.items.map(i => i.photo));
  const photos = feed.photos.filter((p: any) => !(p.state === "uploading" && queued.has(p.id)));
  const ready = feed.photos.filter((p: any) => p.state === "ready");
  const people: { id: string; name: string; you: boolean; owner?: boolean }[] = feed.members ?? [];
  const names = new Map(people.map(m => [m.id, m.you ? `${m.name} (you)` : m.name]));
  const shown = by ? photos.filter((p: any) => p.uploader === by) : photos;
  const share = () => { setMsg(""); setSharing(true); load(); };
  const removePerson = async (person: { id: string; name: string }) => {
    if (!confirm(`Remove ${person.name}? Their photos stay, but their comments are hidden and come out of the book. The invite link will change.`)) return;
    if (await run(db.rpc("remove_member", { p_album: id, p_user: person.id }))) setMsg(`${person.name} was removed. Copy the new link to invite others.`);
  };
  const leave = async () => {
    if (!confirm("Leave this album? Your photos stay, but your comments will be hidden and come out of the book. You’ll need an invite link to come back.")) return;
    const { error } = await db.rpc("leave_album", { p_album: id });
    if (error) return setMsg(error.code === "PGRST202" ? OUTDATED_DB : "Couldn’t leave the album. Check your connection and try again.");
    forgetAlbum(id);
    location.href = "/books";
  };
  const choose = () => picker.current!.click();
  const invite = () => navigator.clipboard.writeText(`${location.origin}/album/${id}?invite=${feed.invite}`)
    .then(() => setMsg("Invite link copied. Send it to your friends."), () => setMsg(`Copy this link: ${location.origin}/album/${id}?invite=${feed.invite}`));

  return <main className={`album${feed.member ? " member" : ""}`}>
    <a className="back" href="/books">← Your books</a>
    {feed.owner && <Steps album={id} current={1} />}
    {/* Members get a bar down the left; someone still joining just sees the title. */}
    <div className={feed.member ? "columns" : undefined}>
    <aside className={feed.member ? "side" : undefined} aria-label="About this book">
    <header className="albumhead"><h1>{feed.title}</h1>
      {feed.member && (name === null
        ? <p className="whoami">You’re <b>{feed.name}</b> in this book. <button className="link" onClick={() => setName(feed.name)}>Change name</button></p>
        : <form className="row" onSubmit={async e => { e.preventDefault(); if (await run(db.rpc("set_name", { p_name: name }))) setName(null); }}>
            <input aria-label="Your name in the book" required maxLength={40} value={name} onChange={e => setName(e.target.value)} />
            <button>Save name</button><button type="button" className="ghost" onClick={() => setName(null)}>Cancel</button></form>)}
    </header>
    {feed.member && feed.owner && <Next title={uploads.busy ? "Adding your photos. You can keep going while they upload." : !ready.length ? "Add your first photos to begin." : `${ready.length} photo${ready.length === 1 ? "" : "s"} in. Their comments become captions.`}>
      <button className="ghost" onClick={share}>Share</button>
      {ready.length > 0 && <a className="button" href={`/album/${id}/book?mode=edit`}>Make the book</a>}
    </Next>}
    {feed.member && !feed.owner && <p><a className="button ghost" href={`/album/${id}/book?mode=preview`}>View book</a></p>}
    {feed.member && !feed.owner && <p><button className="button ghost" onClick={leave}>Leave album</button></p>}
    {feed.member && <p><button className="button ghost" onClick={() => setReminding(true)}>Add to calendar</button></p>}
    </aside>
    <div>
    {feed.member && feed.has_book === undefined && <p className="banner" role="alert">{OUTDATED_DB}</p>}
    {fatal && <p className="banner" role="alert">{fatal} <button className="link" onClick={load}>Try again</button></p>}

    {user === false && <SignIn why="You’re invited to add photos and memories. Sign in to join in." />}
    {user && !feed.member && <form className="card" onSubmit={async e => {
      e.preventDefault();
      if (await run(db.rpc("join_album", { p_album: id, p_token: token(), p_name: name ?? feed.name ?? "" }))) setName(null);
    }}>
      <h2>Join this album</h2>
      <label>Your name in the book<input required maxLength={40} autoComplete="name" value={name ?? feed.name ?? ""} onChange={e => setName(e.target.value)} /></label>
      <p className="hint">Your name and comments may be printed.</p>
      <button className="wide">Join album</button>
    </form>}

    {feed.member && <>
      <input ref={picker} type="file" hidden multiple accept={ACCEPT} onChange={e => { uploads.add(e.target.files ?? []); e.target.value = ""; }} />
      <button type="button" className={`drop${over ? " over" : ""}`} onClick={choose}>
        <strong>{over ? "Drop to add" : "Drop photos here"}</strong><span>or click to choose. JPG, PNG, WebP or HEIC, up to 50 MB each.</span></button>
      <div className="addbar"><button className="wide" onClick={choose}>＋ Add photos</button></div>
    </>}

    {uploads.items.length > 0 && <section aria-label="Uploading">
      <h2>{uploads.busy ? "Uploading…" : "Some photos need another try"}</h2>
      <ul className="queue">{uploads.items.map(u => <li key={u.key} className={u.status}>
        <img src={u.url} alt="" onError={e => { e.currentTarget.style.visibility = "hidden"; }} />
        {u.status === "error"
          ? <div role="alert"><p><b>{u.file.name}</b> {u.error}</p>
              {u.retry && <button onClick={() => uploads.retry(u.key)}>Try again</button>}
              <button className="ghost" onClick={async () => { uploads.dismiss(u.key); if (u.photo) await run(db.rpc("discard_upload", { p_photo: u.photo })); }}>Dismiss</button></div>
          : <div><p>{u.status === "waiting" ? "Waiting" : `${Math.round(u.progress * 100)}%`}</p>
              <progress max={1} value={u.progress} aria-label={`Uploading ${u.file.name}`} /></div>}
      </li>)}</ul></section>}
    <p role="status" className="toast">{msg}</p>

    {!photos.length && !uploads.items.length && <Empty title="No photos yet">
      <p>{feed.member ? "Add a few favourites. You can always add more later." : "Once you join, you can add the first ones."}</p></Empty>}

    {feed.member && photos.length > 0 && <div className="sort">
      {people.length > 0 && <label>Filter by
        <select value={by} onChange={e => setBy(e.target.value)}><option value="">Everyone ({photos.length})</option>
          {people.map(m => <option key={m.id} value={m.id}>{names.get(m.id)} ({photos.filter((p: any) => p.uploader === m.id).length})</option>)}</select></label>}
      <label>Sort by
        <select value={order} onChange={e => setOrder(e.target.value)}>{SORTS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
    </div>}
    {by && !shown.length && <p className="hint center">No photos from {names.get(by)} yet.</p>}

    {/* The feed already arrives oldest taken first. */}
    <div className="gallery">{(order === SORTS[0][0] ? shown : sortPhotos(shown, order)).map((p: any) => {
      const local = uploads.previews.get(p.id);
      return <figure key={p.id} className="print">
        <div className="shot">
          {p.thumb ? <button className="view" aria-label="Open photo" onClick={() => setOpen(p.thumb)}><img src={p.thumb} alt="" loading="lazy" /></button>
            : <>{local && p.state === "processing" && <img className="preview" src={local} alt="" onError={e => { e.currentTarget.style.display = "none"; }} />}
                <p className={p.state}>{status(p)}</p></>}
          {(feed.owner || (p.mine && (p.state === "failed" || p.state === "uploading"))) &&
            <button className="x" aria-label="Remove photo" title="Remove photo" onClick={() => {
              if (!feed.owner) return run(db.rpc("discard_upload", { p_photo: p.id }));
              if (confirm("Remove this photo, its comments and its files for good?")) run(db.from("photos").delete().eq("id", p.id));
            }}>×</button>}
        </div>
        {(p.mine || feed.owner) && (p.state === "failed" || (p.state === "processing" && (p.problem || p.waited > 120))) &&
          <button onClick={() => run(db.rpc("retry_photo", { p_photo: p.id }))}>Retry</button>}
        <figcaption>
          {names.has(p.uploader) && <p className="hint">Filter by {names.get(p.uploader)}</p>}
          {p.comments.map((c: any) => editing?.id === c.id
            ? <form className="comment edit" key={c.id} onSubmit={async e => {
                e.preventDefault();
                if (await run(db.rpc("edit_comment", { p_comment: c.id, p_body: editing!.text }))) setEditing(null);
              }}>
                <input aria-label="Edit your comment" autoFocus required pattern=".*\S.*" maxLength={1000} value={editing!.text}
                  onChange={e => setEditing({ id: c.id, text: e.target.value })} onKeyDown={e => { if (e.key === "Escape") setEditing(null); }} />
                <span className="tools"><button className="chip">Save</button><button type="button" className="chip" onClick={() => setEditing(null)}>Cancel</button></span>
              </form>
            : <p className="comment" key={c.id}>
              <q>{c.body}</q> <span className="by">{c.name}</span>
              {(feed.owner || c.mine) && <span className="tools">
                {c.mine && <button className="chip" onClick={() => setEditing({ id: c.id, text: c.body })}>Edit</button>}
                <button className="chip" onClick={() => confirm("Delete this comment? It comes off the book too.")
                  && run(db.from("comments").delete().eq("id", c.id))}>Delete</button></span>}
            </p>)}
        </figcaption>
        {feed.owner && p.state === "ready" && (!feed.has_book
          ? <p className="hint inbook">✓ Will be in the book</p>
          : p.in_book ? <p className="row spread-apart inbook"><span className="hint">★ In the book</span>
              <button className="ghost" disabled={!!adding} onClick={() => removeFromBook(p.id, p.comments.map((c: any) => c.id))}>{adding === p.id ? "Removing…" : "Remove from book"}</button></p>
          : <button className="ghost inbook" disabled={!!adding} onClick={() => addToBook(p.id)}>{adding === p.id ? "Adding…" : "☆ Add to book"}</button>)}
        {feed.member && p.state === "ready" && <form className="respond" onSubmit={async e => {
          e.preventDefault(); const f = e.currentTarget;
          if (await run(db.from("comments").insert({ photo_id: p.id, body: new FormData(f).get("body") }))) f.reset();
        }}>
          <button type="button" className="heart" aria-pressed={p.liked} aria-label={`${p.liked ? "Unlike" : "Like"}, ${p.likes} so far`} onClick={() => run(p.liked
            ? db.from("likes").delete().eq("photo_id", p.id) : db.from("likes").insert({ photo_id: p.id }))}><span aria-hidden="true">{p.liked ? "♥" : "♡"}</span> {p.likes || ""}</button>
          <input name="body" aria-label="Your memory of this photo" placeholder="Add your favorite memory" required maxLength={1000} enterKeyHint="send" />
          <button>Post</button></form>}
      </figure>;
    })}</div>
    {open && <Lightbox src={open} onClose={() => setOpen(null)} />}
    {reminding && <Modal label="Add reminders to your calendar" onClose={() => setReminding(false)}>
      <h2>Remind me to add photos</h2>
      <p>On the 1st of January, April and July, then every Thursday from October until Thanksgiving. Repeats every year.</p>
      <h3>Apple Calendar or Outlook</h3>
      <a className="button wide" href={`/api/calendar?${new URLSearchParams({ album: id, title: feed.title })}`}>Add all reminders</a>
      <h3>Google Calendar</h3>
      <p className="hint">Google adds one at a time. Open each and click Save.</p>
      {SERIES.map((s, i) => <a key={s.id} className="button ghost wide" target="_blank" rel="noreferrer"
        href={googleLink(s, feed.title, `${location.origin}/album/${id}`)}>{i + 1}. {s.label}</a>)}
    </Modal>}
    {sharing && feed.owner && <Modal label="Share this album" onClose={() => setSharing(false)}>
      <h2>Share this album</h2>
      <p>Anyone with the invite link can join and add photos.</p>
      <button className="wide" onClick={invite}>Copy invite link</button>
      <p role="status">{msg}</p>
      <h3>In this album</h3>
      <ul className="people">{people.map(m => <li key={m.id}><span>{names.get(m.id)}</span>
        {m.owner || m.you ? <span className="hint">Organizer</span> : <button className="chip" onClick={() => removePerson(m)}>Remove</button>}</li>)}</ul>
    </Modal>}
    </div>
    </div>
  </main>;
}
