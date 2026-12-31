import { Fragment } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { type AgendaAppointment, listAppointments } from "../api/appointments";
import { AddIcon } from "../components/icons";
import { Loader } from "../components/Loader";
import type { ListState } from "../components/RecordList";
import { SessionTime, SessionTitle } from "../components/SessionTexts";
import {
  addDays,
  formatDay,
  formatWeekday,
  isDate,
  toLocal,
  today,
  weekPeriod,
  weekStart,
} from "../format/datetime";
import { useStrings } from "../i18n";

export function AgendaScreen() {
  const { shell, agenda } = useStrings();
  const [params] = useSearchParams();
  const state = useLocation().state as ListState | null;
  const asked = params.get("week") ?? "";
  const sunday = weekStart(isDate(asked) ? asked : today());
  const range = `${formatDay(sunday)} – ${formatDay(addDays(sunday, 6))}`;

  return (
    <>
      <div className="list-header">
        <h1>{shell.agenda}</h1>
        <Link to={`/agenda/new?week=${sunday}`} className="button primary">
          <AddIcon />
          {agenda.add}
        </Link>
      </div>
      {state?.deleted && (
        <p role="status" className="notice">
          {agenda.deleted}
        </p>
      )}
      <div className="week-controls" role="group" aria-label={agenda.weeks}>
        <Link to={`/agenda?week=${addDays(sunday, -7)}`} className="button">
          {agenda.previousWeek}
        </Link>
        <Link to="/agenda" className="button">
          {agenda.today}
        </Link>
        <Link to={`/agenda?week=${addDays(sunday, 7)}`} className="button">
          {agenda.nextWeek}
        </Link>
      </div>
      <h2 className="week-range" aria-live="polite">
        {range}
      </h2>
      {/* The key starts another week from nothing, so a late answer for this one is dropped. */}
      <Loader key={sunday} load={() => listAppointments(weekPeriod(sunday))}>
        {(sessions) => <Week sunday={sunday} sessions={sessions} />}
      </Loader>
    </>
  );
}

function Week({ sunday, sessions }: { sunday: string; sessions: AgendaAppointment[] }) {
  const { agenda } = useStrings();
  const now = today();
  const days = [0, 1, 2, 3, 4, 5, 6].map((index) => {
    const date = addDays(sunday, index);
    // A session belongs to the day it starts. The API also returns the one that started on
    // the Saturday before and ends in this week: it is shown in its own week only.
    const started = sessions.filter(({ starts_at }) => toLocal(starts_at).date === date);
    return { date, sessions: started };
  });

  return (
    <>
      {days.every((day) => day.sessions.length === 0) && <p className="empty">{agenda.empty}</p>}
      <ol className="week">
        {days.map((day) => (
          <li key={day.date} className="day">
            <h3 aria-current={day.date === now ? "date" : undefined}>
              <span>{formatWeekday(day.date)}</span> <span>{formatDay(day.date)}</span>
            </h3>
            {day.sessions.length > 0 && (
              <ul>
                {day.sessions.map((session) => (
                  <li key={session.id}>
                    <SessionCard session={session} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

function SessionCard({ session }: { session: AgendaAppointment }) {
  return (
    <Link to={`/agenda/${session.id}`} className="session">
      <p>
        <SessionTime {...session} />
      </p>
      <p className="session-title">
        <SessionTitle {...session} />
      </p>
      <Names attendees={session.attendees} />
    </Link>
  );
}

/** How many names a card shows before it only counts the others. */
const NAMES_SHOWN = 3;

function Names({ attendees }: Pick<AgendaAppointment, "attendees">) {
  if (attendees.length === 0) return null;
  const others = attendees.length - NAMES_SHOWN;
  const more = `+${others}`;
  return (
    <p>
      {attendees.slice(0, NAMES_SHOWN).map(({ client_id, client_name }, index) => (
        <Fragment key={client_id}>
          {index > 0 && ", "}
          {/* Typed by the user in any language: isolate its direction. */}
          <bdi>{client_name}</bdi>
        </Fragment>
      ))}
      {others > 0 && (
        <>
          {" "}
          <bdi dir="ltr">{more}</bdi>
        </>
      )}
    </p>
  );
}
