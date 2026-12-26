// Upload rules shared by the browser, the API route and the tests.
export const MAX_BYTES = 50 * 1024 * 1024; // also enforced in add_photo()
export const PART_BYTES = 5 * 1024 * 1024; // smallest part size multipart upload allows
export const ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,.heic,.heif";

export function fileProblem({ name, size }) {
  if (!/\.(jpe?g|png|webp|heic|heif)$/i.test(name)) return "isn’t a JPG, PNG, WebP or HEIC photo";
  if (!size) return "is empty";
  if (size > MAX_BYTES) return `is larger than ${MAX_BYTES / 1024 / 1024} MB`;
  return null;
}

export const partSizes = size => Array.from({ length: Math.ceil(size / PART_BYTES) },
  (_, i) => Math.min(PART_BYTES, size - i * PART_BYTES));
