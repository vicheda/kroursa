"use client";
import { useState } from "react";
import { db } from "../lib/db";
export default function SignIn({ why = "Sign in to add photos, likes and comments." }: { why?: string }) {
  const [email, setEmail] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  return <section className="card">
    <h2>Sign in</h2>
    <p>{why} New here? This makes your account too.</p>
    <button className="wide" onClick={() => db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.href } })}>Sign in with Google</button>
    <p className="or">or get a link by email</p>
    <form onSubmit={async e => {
      e.preventDefault(); setBusy(true);
      const { error } = await db.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href } });
      setMsg(error ? `That didn’t work: ${error.message}. Check the address and try again.` : "Check your email and open the sign-in link on this device.");
      setBusy(false);
    }}>
      <input type="email" required placeholder="you@example.com" aria-label="Email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
      <button className="wide ghost" disabled={busy}>Email me a link</button>
    </form>
    <p role="status">{msg}</p>
  </section>;
}
