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

// Below, a "date" is a calendar day written 2027-01-03 and a "time" is written 09:30, as in
// the browser's own inputs. Both are always Israel time, whatever the computer's time zone.

export interface LocalDateTime {
  date: string;
  time: string;
}

const DAY_MS = 86_400_000;
const FIRST_YEAR = 2000;
const LAST_YEAR = 2100;

const partsFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
// A calendar day has no time zone: it is handled as midnight UTC, where no day is shorter.
const weekdayFormat = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", weekday: "long" });
const dayFormat = new Intl.DateTimeFormat("he-IL", {
  timeZone: "UTC",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function localAt(instant: number): LocalDateTime {
  const parts = new Map(
    partsFormat.formatToParts(instant).map(({ type, value }) => [type, value] as const),
  );
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) ?? "";
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}`,
  };
}

/** What the clock and the calendar show in Israel at a UTC datetime sent by the API. */
export function toLocal(iso: string): LocalDateTime {
  return localAt(parse(iso).getTime());
}

/**
 * The UTC datetime of a day and time in Israel. Null when the clock never shows that time,
 * because summer time starts. When winter time makes an hour repeat, its first occurrence.
 */
export function toUtc(date: string, time: string): string | null {
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  // The offset one day before and one day after: they differ around a clock change.
  const candidates = [asUtc - DAY_MS, asUtc + DAY_MS].map((instant) => {
    const local = localAt(instant);
    return asUtc - (Date.parse(`${local.date}T${local.time}:00Z`) - instant);
  });
  const found = candidates
    .sort((a, b) => a - b)
    .find((instant) => {
      const local = localAt(instant);
      return local.date === date && local.time === time;
    });
  return found === undefined ? null : new Date(found).toISOString().replace(".000Z", "Z");
}

/** Whether a text is a real calendar day, in the years an agenda can show. */
export function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  // JavaScript turns 31 February into a day of March.
  if (Number.isNaN(day.getTime()) || !day.toISOString().startsWith(text)) return false;
  return day.getUTCFullYear() >= FIRST_YEAR && day.getUTCFullYear() <= LAST_YEAR;
}

export function today(): string {
  return localAt(Date.now()).date;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The Sunday that starts the week of a day. */
export function weekStart(date: string): string {
  return addDays(date, -new Date(`${date}T00:00:00Z`).getUTCDay());
}

/** From midnight to midnight in Israel. */
function period(date: string, days: number): { from: string; to: string } {
  const from = toUtc(date, "00:00");
  const to = toUtc(addDays(date, days), "00:00");
  if (!from || !to) throw new RangeError("Expected days that start and end at midnight");
  return { from, to };
}

/** 23, 24 or 25 hours. */
export function dayPeriod(date: string) {
  return period(date, 1);
}

/** 167, 168 or 169 hours. */
export function weekPeriod(sunday: string) {
  return period(sunday, 7);
}

export function formatWeekday(date: string): string {
  return weekdayFormat.format(new Date(`${date}T00:00:00Z`));
}

export function formatDay(date: string): string {
  return dayFormat.format(new Date(`${date}T00:00:00Z`));
}
