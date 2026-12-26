"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { db } from "../lib/db";
import strip from "./assets/photostrip.png";
import book from "./assets/photobook.png";

export default function Welcome() {
  const [user, setUser] = useState(false);
  useEffect(() => {
    const s = db.auth.onAuthStateChange((_, x) => setUser(!!x));
    return () => s.data.subscription.unsubscribe();
  }, []);

  return <main className="welcome">
    <nav className="account" aria-label="Account">
      {user ? <><a className="button" href="/books">my books</a><button className="ghost" onClick={() => db.auth.signOut()}>log out</button></>
        : <a className="button" href="/books">get started</a>}
    </nav>
    <div className="film">
      <Image className="reel" src={strip} alt="" priority sizes="(max-width: 48rem) 300vw, 100vw" />
      <p className="frame one">build your photobook communally with your friends or family!</p>
      <h1 className="frame two">make ur<br />photobook</h1>
      <div className="frame three"><Image src={book} alt="An open, blank photo book" priority sizes="(max-width: 48rem) 90vw, 34vw" /></div>
    </div>
  </main>;
}
