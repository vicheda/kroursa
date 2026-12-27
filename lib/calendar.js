// Calendar reminders to add photos: January, April and July 1, then Thursdays from October until US Thanksgiving.
// Each is a yearly repeating all-day event, so Thanksgiving is right every year.
const NAME = "Add photos to";
const thursday = d => d.getUTCDay() === 4;

export const SERIES = [
  { id: "quarterly", label: "January, April and July", rule: "FREQ=YEARLY;BYMONTH=1,4,7;BYMONTHDAY=1",
    on: d => [0, 3, 6].includes(d.getUTCMonth()) && d.getUTCDate() === 1 },
  { id: "october", label: "Weekly in October", rule: "FREQ=YEARLY;BYMONTH=10;BYDAY=TH",
    on: d => d.getUTCMonth() === 9 && thursday(d) },
  // The fourth Thursday of November is Thanksgiving, so this stops there.
  { id: "november", label: "Weekly until Thanksgiving", rule: "FREQ=YEARLY;BYMONTH=11;BYDAY=1TH,2TH,3TH,4TH",
    on: d => d.getUTCMonth() === 10 && thursday(d) && d.getUTCDate() <= 28 },
];

const stamp = d => d.toISOString().slice(0, 10).replaceAll("-", "");
const addDays = (d, n) => new Date(d.getTime() + n * 24 * 3600e3);

// A series has to start on one of its own dates: the first after today.
export function firstDate(series, now) {
  let d = addDays(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())), 1);
  while (!series.on(d)) d = addDays(d, 1);
  return d;
}

// Google adds one event per link.
export const googleLink = (series, title, link, now = new Date()) => {
  const start = firstDate(series, now);
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: "TEMPLATE", text: `${NAME} “${title}”`,
    dates: `${stamp(start)}/${stamp(addDays(start, 1))}`, recur: `RRULE:${series.rule}`, details: link })}`;
};

const escape = s => String(s).replace(/[\\;,]/g, "\\$&").replace(/\r?\n|\r/g, "\\n");
// Lines longer than 75 bytes are continued on the next one, without splitting a character.
function fold(line) {
  let out = "", used = 0;
  for (const c of line) {
    const size = new TextEncoder().encode(c).length;
    if (used + size > 75) { out += "\r\n "; used = 1; }
    out += c; used += size;
  }
  return out;
}

// One file with all the series, for Apple Calendar, Outlook and the like.
export function calendarFile(album, title, link, now = new Date()) {
  const events = SERIES.flatMap(s => {
    const start = firstDate(s, now);
    return ["BEGIN:VEVENT", `UID:${album}-${s.id}@photobook`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d{3}/g, "")}`,
      `DTSTART;VALUE=DATE:${stamp(start)}`, `DTEND;VALUE=DATE:${stamp(addDays(start, 1))}`, `RRULE:${s.rule}`,
      `SUMMARY:${escape(`${NAME} “${title}”`)}`, `DESCRIPTION:${escape(link)}`, `URL:${link}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Add your photos", "TRIGGER:PT10H", "END:VALARM", "END:VEVENT"];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Photo book//Reminders//EN", ...events, "END:VCALENDAR", ""].map(fold).join("\r\n");
}
