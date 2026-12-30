import { useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import {
  addAttendee,
  type AppointmentDetail,
  type Attendance,
  type Attendee,
  getAppointment,
  removeAttendee,
  setAttendance,
  setCancelled,
} from "../api/appointments";
import { type Client, clients, listActive, services } from "../api/records";
import { useAction } from "../api/useAction";
import { FormField } from "../components/FormField";
import { Loader } from "../components/Loader";
import type { ListState } from "../components/RecordList";
import { SessionTime, SessionTitle } from "../components/SessionTexts";
import { AttendanceChip, CancelledChip } from "../components/StatusChip";
import { ValidatedForm } from "../components/ValidatedForm";
import { formatDay, formatWeekday, toLocal, weekStart } from "../format/datetime";
import { useStrings } from "../i18n";

const ATTENDANCES = ["present", "absent", "expected"] as const;

export function AppointmentScreen() {
  const { id = "" } = useParams();
  return (
    <div className="record">
      <Loader key={id} load={() => loadSession(id)}>
        {({ session, serviceName }) => <Session loaded={session} serviceName={serviceName} />}
      </Loader>
    </div>
  );
}

async function loadSession(id: string) {
  const session = await getAppointment(id);
  const service = session.service_id === null ? null : await services.get(session.service_id);
  return { session, serviceName: service?.name ?? null };
}

interface SessionProps {
  loaded: AppointmentDetail;
  serviceName: string | null;
}

function Session({ loaded, serviceName }: SessionProps) {
  const { agenda, fields, records, errors } = useStrings();
  const state = useLocation().state as ListState | null;
  const [session, setSession] = useState(loaded);
  const { sending, failure, run } = useAction();
  const cancelled = session.status === "cancelled";
  const { date } = toLocal(session.starts_at);

  const toggle = () =>
    run(async () => {
      const updated = await setCancelled(session.id, !cancelled);
      setSession((shown) => ({ ...shown, ...updated }));
    });

  return (
    <>
      <Link to={`/agenda?week=${weekStart(date)}`} className="back">
        {agenda.back}
      </Link>
      {state?.saved && (
        <p role="status" className="notice">
          {records.saved}
        </p>
      )}
      <section className="panel">
        <h1>
          <SessionTitle title={session.title} />
        </h1>
        <div role="status">{cancelled && <CancelledChip />}</div>
        <dl className="details">
          <dt>{fields.date}</dt>
          <dd>
            <span>{formatWeekday(date)}</span> <span>{formatDay(date)}</span>
          </dd>
          <dt>{agenda.time}</dt>
          <dd>
            <SessionTime {...session} />
          </dd>
          {serviceName !== null && (
            <>
              <dt>{fields.service}</dt>
              <dd>
                <bdi>{serviceName}</bdi>
              </dd>
            </>
          )}
          {session.note !== null && (
            <>
              <dt>{fields.note}</dt>
              <dd className="note">
                <bdi>{session.note}</bdi>
              </dd>
            </>
          )}
        </dl>
        {cancelled && <p className="hint">{agenda.cancelledHint}</p>}
        <div role="alert" aria-live="assertive" className="form-error">
          {failure && errors[failure]}
        </div>
        <div className="actions">
          {!cancelled && (
            <Link to={`/agenda/${session.id}/edit`} className="button">
              {agenda.edit}
            </Link>
          )}
          {/* Not disabled while sending: the button would lose the keyboard focus. */}
          <button type="button" aria-disabled={sending} onClick={toggle}>
            {cancelled ? agenda.uncancel : agenda.cancel}
          </button>
        </div>
      </section>
      <Attendees
        sessionId={session.id}
        attendees={session.attendees}
        locked={cancelled}
        onChange={(change) =>
          setSession((shown) => ({ ...shown, attendees: change(shown.attendees) }))
        }
      />
    </>
  );
}

interface AttendeesProps {
  sessionId: string;
  attendees: Attendee[];
  /** The attendance of a cancelled session cannot change. */
  locked: boolean;
  onChange: (change: (attendees: Attendee[]) => Attendee[]) => void;
}

function Attendees({ sessionId, attendees, locked, onChange }: AttendeesProps) {
  const { agenda, attendance } = useStrings();
  const heading = useRef<HTMLHeadingElement>(null);
  const summary = ATTENDANCES.map((value) => {
    const count = attendees.filter((attendee) => attendee.attendance === value).length;
    return `${attendance[value]}: ${count}`;
  }).join(" · ");

  /** The server's answer replaces what is shown, or is added when the client is new. */
  function show(updated: Attendee) {
    onChange((shown) =>
      shown.some(({ client_id }) => client_id === updated.client_id)
        ? shown.map((one) => (one.client_id === updated.client_id ? updated : one))
        : [...shown, updated],
    );
  }

  async function remove(clientId: string) {
    await removeAttendee(sessionId, clientId);
    onChange((shown) => shown.filter(({ client_id }) => client_id !== clientId));
    // The button is gone: keyboard users continue from the top of the list.
    heading.current?.focus();
  }

  return (
    <section className="panel">
      <h2 ref={heading} tabIndex={-1}>
        {agenda.attendees}
      </h2>
      <p role="status" className="summary">
        {attendees.length > 0 ? summary : agenda.noAttendees}
      </p>
      {attendees.length > 0 && (
        <ul className="attendees">
          {attendees.map((attendee) => (
            <AttendeeRow
              key={attendee.client_id}
              attendee={attendee}
              locked={locked}
              onSet={async (value) =>
                show(await setAttendance(sessionId, attendee.client_id, value))
              }
              onRemove={() => remove(attendee.client_id)}
            />
          ))}
        </ul>
      )}
      {!locked && (
        <Loader load={() => listActive(clients)}>
          {(active) => (
            <AddAttendee
              choices={active.filter(
                ({ id }) => !attendees.some(({ client_id }) => client_id === id),
              )}
              onAdd={async (clientId) => show(await addAttendee(sessionId, clientId))}
            />
          )}
        </Loader>
      )}
    </section>
  );
}

interface RowProps {
  attendee: Attendee;
  locked: boolean;
  onSet: (value: Attendance) => Promise<void>;
  onRemove: () => Promise<void>;
}

function AttendeeRow({ attendee, locked, onSet, onRemove }: RowProps) {
  const { agenda, attendance, errors } = useStrings();
  const { sending, failure, run } = useAction();
  const { client_name: name, attendance: current } = attendee;

  return (
    <li>
      <p className="attendee-name">
        <bdi>{name}</bdi>
        <AttendanceChip attendance={current} />
      </p>
      {!locked && (
        <div className="actions" role="group" aria-label={name}>
          {ATTENDANCES.map((value) => (
            <button
              key={value}
              type="button"
              className={`mark mark-${value}`}
              aria-pressed={value === current}
              aria-disabled={sending}
              onClick={() => value !== current && run(() => onSet(value))}
            >
              {attendance[value]}
            </button>
          ))}
          {/* The API refuses to remove someone whose attendance is recorded. */}
          {current === "expected" && (
            <button type="button" aria-disabled={sending} onClick={() => run(onRemove)}>
              {agenda.remove}
            </button>
          )}
        </div>
      )}
      <div role="alert" aria-live="assertive" className="form-error">
        {failure && errors[failure]}
      </div>
    </li>
  );
}

interface AddProps {
  choices: Client[];
  onAdd: (clientId: string) => Promise<void>;
}

function AddAttendee({ choices, onAdd }: AddProps) {
  const strings = useStrings();
  const [chosen, setChosen] = useState("");
  const [checked, setChecked] = useState(false);

  return (
    <ValidatedForm
      submitLabel={strings.agenda.addAttendee}
      sendingLabel={strings.agenda.adding}
      validate={() => {
        setChecked(true);
        return chosen !== "";
      }}
      send={async () => {
        await onAdd(chosen);
        setChosen("");
        setChecked(false);
      }}
    >
      <FormField
        kind="select"
        label={strings.fields.client}
        hint={choices.length === 0 ? strings.agenda.noMoreClients : undefined}
        error={checked && chosen === "" && strings.validation.clientRequired}
        name="client"
        value={chosen}
        onChange={(event) => setChosen(event.target.value)}
      >
        <option value="">{strings.agenda.chooseClient}</option>
        {choices.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </FormField>
    </ValidatedForm>
  );
}
