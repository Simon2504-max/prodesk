import { countCharacters, type Problem } from "../auth/validation";
import { addDays, isDate, toLocal, toUtc } from "../format/datetime";

// These limits mirror the API (backend/app/schemas.py and appointments.py).
const TITLE_MAX = 100;
const LONGEST_MS = 24 * 3_600_000;

export interface PeriodFields {
  date: string;
  startTime: string;
  endTime: string;
  endsNextDay: boolean;
}

export interface Period {
  starts_at: string;
  ends_at: string;
}

type PeriodProblems = Record<"date" | "startTime" | "endTime", Problem>;

/** Without a title, the session shows the name of its service. */
export function checkTitle(value: string): Problem {
  return countCharacters(value.trim()) > TITLE_MAX ? "titleTooLong" : null;
}

/** The API refuses a session without a service: it could never be charged. */
export function checkService(id: string): Problem {
  return id === "" ? "serviceRequired" : null;
}

export function periodFields({ starts_at, ends_at }: Period): PeriodFields {
  const start = toLocal(starts_at);
  const end = toLocal(ends_at);
  return {
    date: start.date,
    startTime: start.time,
    endTime: end.time,
    endsNextDay: end.date !== start.date,
  };
}

/**
 * The period typed in the form, or what is wrong with it. A side that still shows what is
 * stored keeps the stored value: the fields have no seconds, and cannot tell the two
 * occurrences of a repeated hour apart.
 */
export function readPeriod(
  fields: PeriodFields,
  stored: Period | null,
): { period: Period | null; problems: PeriodProblems } {
  const problems: PeriodProblems = { date: null, startTime: null, endTime: null };
  const before = stored && periodFields(stored);
  const sameDate = before?.date === fields.date;
  const keepStart = sameDate && before.startTime === fields.startTime;
  const keepEnd =
    sameDate && before.endTime === fields.endTime && before.endsNextDay === fields.endsNextDay;
  if (stored && keepStart && keepEnd) {
    return { period: { starts_at: stored.starts_at, ends_at: stored.ends_at }, problems };
  }

  const validDate = isDate(fields.date);
  const endDate = validDate && fields.endsNextDay ? addDays(fields.date, 1) : fields.date;
  const convert = (date: string, time: string) => (validDate ? toUtc(date, time) : null);
  const start = stored && keepStart ? stored.starts_at : convert(fields.date, fields.startTime);
  const end = stored && keepEnd ? stored.ends_at : convert(endDate, fields.endTime);

  if (!validDate) problems.date = "dateInvalid";
  if (!fields.startTime) problems.startTime = "timeRequired";
  else if (validDate && !start) problems.startTime = "timeSkipped";
  if (!fields.endTime) problems.endTime = "timeRequired";
  else if (validDate && !end) problems.endTime = "timeSkipped";
  if (!validDate || !start || !end) return { period: null, problems };

  const length = Date.parse(end) - Date.parse(start);
  if (length <= 0) problems.endTime = "endNotAfterStart";
  else if (length > LONGEST_MS) problems.endTime = "periodTooLong";
  return {
    period: problems.endTime ? null : { starts_at: start, ends_at: end },
    problems,
  };
}
