export const SORTS = [
  ["taken-old", "Date taken (oldest first)"],
  ["taken-new", "Date taken (newest first)"],
  ["added-new", "Date added (newest first)"],
  ["added-old", "Date added (oldest first)"],
];

// A photo with no capture date counts as taken when it was added, as the database and the book do.
export function sortPhotos(photos, order) {
  const [by, direction] = order.split("-");
  const when = p => Date.parse((by === "taken" && p.taken_at) || p.created_at) || 0;
  return [...photos].sort((a, b) => (direction === "new" ? -1 : 1) * (when(a) - when(b) || a.id.localeCompare(b.id)));
}
