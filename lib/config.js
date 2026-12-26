export const R2_VARS = ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"];
export const OUTDATED_DB = "The database is missing an update. Run the newest files in the supabase folder in the Supabase SQL editor.";
// Names only: values must never reach a log or a response.
export const missingEnv = (names, env = process.env) => names.filter(n => !env[n]?.trim());
