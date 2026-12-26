import { db } from "./db";

// Calls /api/files as the signed-in user; throws with a message that can be shown.
export async function callApi(body: object) {
  const { data } = await db.auth.getSession();
  let r: Response;
  try {
    r = await fetch("/api/files", { method: "POST", body: JSON.stringify(body),
      headers: data.session ? { authorization: `Bearer ${data.session.access_token}` } : {} });
  } catch { throw new Error("Couldn’t reach the server. Check your connection."); }
  const out = await r.json().catch(() => ({ error: `Server error (HTTP ${r.status}).` }));
  if (!r.ok || out.error) throw new Error(out.error ?? `Server error (HTTP ${r.status}).`);
  return out;
}
