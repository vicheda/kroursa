"use client";
import { db } from "../lib/db";
export default function SignIn({ why = "Sign in to add photos, likes and comments." }: { why?: string }) {
  return <section className="card">
    <h2>Sign in</h2>
    <p>{why} This will also automatically create a new account if you don't have one.</p>
    <button className="wide" onClick={() => db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.href } })}>Sign in with Google</button>
  </section>;
}
