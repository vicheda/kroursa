"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { db } from "../lib/db";
import strip from "./assets/photostrip.png";
import book from "./assets/photobook.png";
import polaroid from "./assets/photofilm_mobile.png";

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
      <Image className="reel" src={strip} alt="" sizes="(max-width: 48rem) 1px, 100vw" />
      <Image className="polaroid" src={polaroid} alt="" sizes="(max-width: 48rem) 140vw, 1px" />
      <h1 className="frame two">make ur<br />photobook</h1>
      <p className="frame one">build your photobook communally with your friends or family!</p>
      <a className="button start" href="/books">{user ? "my books" : "get started"}</a>
      <div className="frame three"><Image src={book} alt="An open, blank photo book" sizes="(max-width: 48rem) 1px, 34vw" /></div>
    </div>
  </main>;
}
