const TIME_ZONE = "Asia/Jerusalem";

const dateFormat = new Intl.DateTimeFormat("he-IL", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("he-IL", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function parse(iso: string): Date {
  // Without a time zone the browser would silently assume its own.
  const date = /T.*(Z|[+-]\d{2}:\d{2})$/.test(iso) ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) {
    throw new RangeError("Expected an ISO 8601 datetime with a time zone");
  }
  return date;
}

/** The day in Israel of a UTC datetime sent by the API. */
export function formatDate(iso: string): string {
  return dateFormat.format(parse(iso));
}

/** The time in Israel of a UTC datetime sent by the API. */
export function formatTime(iso: string): string {
  return timeFormat.format(parse(iso));
}

export function formatDateTime(iso: string): string {
  return `${formatDate(iso)} ${formatTime(iso)}`;
}
