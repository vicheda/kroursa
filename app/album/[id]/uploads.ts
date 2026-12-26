"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { fileProblem } from "../../../lib/files.js";
import { uploadFile } from "../../../lib/upload.js";

export type Upload = { key: string; file: File; url: string; progress: number; status: "waiting" | "sending" | "error"; error?: string; photo?: string; retry: boolean };
const AT_ONCE = 3;

// The upload queue: a thumbnail appears as soon as a file is chosen, and each one succeeds or fails by itself.
export function useUploads(api: (action: string, body?: object) => Promise<any>, onSent: () => void) {
  const [items, setItems] = useState<Upload[]>([]), [sent, setSent] = useState(0);
  const running = useRef(new Set<string>());
  // Local copies shown while the server is still making thumbnails.
  const previews = useRef(new Map<string, string>());
  const patch = (key: string, change: Partial<Upload>) => setItems(list => list.map(i => i.key === key ? { ...i, ...change } : i));

  const add = useCallback((files: Iterable<File>) => {
    const next = Array.from(files, (file): Upload => {
      const problem = fileProblem(file);
      return { key: `${file.name}-${file.size}-${file.lastModified}`, file, url: URL.createObjectURL(file), progress: 0,
        status: problem ? "error" : "waiting", error: problem ? `It ${problem}.` : undefined, retry: !problem };
    });
    setItems(list => [...list.filter(i => !next.some(n => n.key === i.key && i.status === "error")), ...next.filter(n => !list.some(i => i.key === n.key && i.status !== "error"))]);
  }, []);

  useEffect(() => {
    for (const item of items) {
      if (running.current.size >= AT_ONCE) break;
      if (item.status !== "waiting" || running.current.has(item.key)) continue;
      running.current.add(item.key);
      patch(item.key, { status: "sending" });
      uploadFile(api, item.file, (progress: number) => patch(item.key, { progress }), (photo: string) => patch(item.key, { photo }))
        .then((photo: string) => {
          previews.current.set(photo, item.url);
          running.current.delete(item.key);
          setSent(n => n + 1);
          setItems(list => list.filter(i => i.key !== item.key));
          onSent();
        })
        .catch((e: Error) => { running.current.delete(item.key); patch(item.key, { status: "error", error: e.message }); });
    }
  }, [items, api, onSent]);

  const busy = items.some(i => i.status !== "error");
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [busy]);

  return { items, sent, busy, add, previews: previews.current,
    retry: (key: string) => patch(key, { status: "waiting", progress: 0, error: undefined }),
    dismiss: (key: string) => setItems(list => list.filter(i => i.key !== key)) };
}
