import { fileProblem, PART_BYTES } from "./files.js";

const PART_TIMEOUT = 4 * 60e3; // 5 MB at about 20 KB/s
const wait = ms => new Promise(r => setTimeout(r, ms));

// XHR rather than fetch, for upload progress. Tests run without it.
function send(url, blob, onBytes) {
  if (typeof XMLHttpRequest === "undefined") return fetch(url, { method: "PUT", body: blob, signal: AbortSignal.timeout(PART_TIMEOUT) }).then(r => r.status);
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.timeout = PART_TIMEOUT;
    x.upload.onprogress = e => onBytes(e.loaded);
    x.onload = () => resolve(x.status);
    x.onerror = x.ontimeout = x.onabort = reject;
    x.send(blob);
  });
}

async function putPart(url, blob, onBytes) {
  for (let attempt = 1; ; attempt++) {
    let status;
    // A stalled connection times out so it can be retried, not hang the queue.
    try {
      status = await send(url, blob, onBytes);
      if (status >= 200 && status < 300) return;
    } catch {} // the browser hides why: offline, or storage CORS rejecting this address
    if (attempt === 3) throw new Error(status
      ? `File storage refused the upload (HTTP ${status}).`
      : "Couldn’t reach file storage. Check your connection. If this happens every time, the storage CORS rule doesn’t allow this address.");
    await wait(attempt * 1500);
  }
}

// api(action, body) resolves with the response or throws with a readable message. Returns the photo's id.
export async function uploadFile(api, file, onProgress = fraction => {}, onStart = id => {}) {
  const problem = fileProblem(file);
  if (problem) throw new Error(`It ${problem}.`);
  const start = await api("start", { name: file.name, size: file.size, modified: file.lastModified });
  onStart(start.photo);
  if (start.finished) return start.photo;
  let sent = start.total - start.parts.length;
  for (const { number, url } of start.parts) {
    const blob = file.slice((number - 1) * PART_BYTES, number * PART_BYTES);
    onProgress(sent / start.total);
    await putPart(url, blob, bytes => onProgress((sent + bytes / blob.size) / start.total));
    sent++;
  }
  onProgress(1);
  await api("complete", { photo: start.photo });
  return start.photo;
}
