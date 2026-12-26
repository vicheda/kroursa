import { createClient } from "@supabase/supabase-js";
import { HeadBucketCommand } from "@aws-sdk/client-s3";
import { r2, Bucket } from "../lib/r2.js";
import { missingEnv, R2_VARS } from "../lib/config.js";
import { tick } from "./jobs.js";
import { renderPdf } from "./book.js";

const missing = missingEnv(["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", ...R2_VARS]);
if (missing.length) {
  console.error(`Worker not started. Set these in .env.local: ${missing.join(", ")}`);
  process.exit(1);
}
try { await r2.send(new HeadBucketCommand({ Bucket })); } catch (e) {
  console.error(`Worker not started. Can't open the R2 bucket (${e.name}, HTTP ${e.$metadata?.httpStatusCode}). Check R2_BUCKET, R2_ACCOUNT_ID and the access keys.`);
  process.exit(1);
}
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
// An export interrupted by a restart starts over.
const reset = await db.from("books").update({ pdf_status: "queued" }).eq("pdf_status", "working");
if (reset.error) console.error(`Books are unavailable (${reset.error.message}). Has supabase/003.sql been run?`);
console.log("Worker running.");
for (;;) {
  let done = 0;
  try { done = await tick({ db, r2, Bucket, log: console.log, render: renderPdf }); }
  catch (e) { console.error(new Date().toISOString(), e.message); }
  if (!done) await new Promise(r => setTimeout(r, 3000));
}
