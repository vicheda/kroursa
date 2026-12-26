// Albums this browser has opened, newest first, with their titles.
export function recentAlbums(): { id: string; title: string }[] {
  try {
    const titles = JSON.parse(localStorage.albumTitles || "{}");
    return JSON.parse(localStorage.albums || "[]").map((id: string) => ({ id, title: titles[id] || "Untitled album" }));
  } catch { return []; }
}
export function renameRecent(id: string, title: string) {
  try { localStorage.albumTitles = JSON.stringify({ ...JSON.parse(localStorage.albumTitles || "{}"), [id]: title }); } catch {}
}
export function forgetAlbum(id: string) {
  try { localStorage.albums = JSON.stringify(JSON.parse(localStorage.albums || "[]").filter((x: string) => x !== id)); } catch {}
}
export function rememberAlbum(id: string, title: string) {
  try {
    localStorage.albums = JSON.stringify([...new Set([id, ...JSON.parse(localStorage.albums || "[]")])]);
    localStorage.albumTitles = JSON.stringify({ ...JSON.parse(localStorage.albumTitles || "{}"), [id]: title });
  } catch {}
}
