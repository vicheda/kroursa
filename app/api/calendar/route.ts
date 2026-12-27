import { calendarFile } from "../../../lib/calendar.js";

// The reminders as a calendar file. It holds only what is in the address, so no sign-in is needed.
export function GET(req: Request) {
  const url = new URL(req.url), album = url.searchParams.get("album") ?? "", title = url.searchParams.get("title")?.slice(0, 80);
  if (!/^[0-9a-f-]{36}$/i.test(album) || !title) return new Response("Unknown album.", { status: 400 });
  return new Response(calendarFile(album, title, `${url.origin}/album/${album}`), {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="photo-book-reminders.ics"' } });
}
