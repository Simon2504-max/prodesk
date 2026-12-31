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
import { getCharge } from "../api/charges";
import { type Client, clients, listActive, type Service, services } from "../api/records";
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
        {({ session, service }) => <Session loaded={session} service={service} />}
      </Loader>
    </div>
  );
}

async function loadSession(id: string) {
  const session = await getAppointment(id);
  const service = session.service_id === null ? null : await services.get(session.service_id);
  return { session, service };
}

/** What an action did to the charges. */
interface ChargeNotice {
  text: string;
  /** Whose charge, when the action was about one client. */
  name?: string;
  chargeId?: string | null;
}

interface SessionProps {
  loaded: AppointmentDetail;
  service: Service | null;
}

function Session({ loaded, service }: SessionProps) {
  const { agenda, fields, records, errors } = useStrings();
  const state = useLocation().state as ListState | null;
  const [session, setSession] = useState(loaded);
  const [notice, setNotice] = useState<ChargeNotice | null>(null);
  const { sending, failure, run } = useAction();
  const cancelled = session.status === "cancelled";
  const { date } = toLocal(session.starts_at);

  const toggle = () =>
    run(async () => {
      setNotice(null);
      const updated = await setCancelled(session.id, !cancelled);
      // The answer has no attendees, but their charges changed: they are read again.
      const fresh = await getAppointment(session.id).catch(() => null);
      const attendees =
        fresh?.attendees ?? session.attendees.map((one) => ({ ...one, charge_id: null }));
      setSession({ ...updated, attendees });
      const text = fresh ? chargesText(session.attendees, attendees) : agenda.chargesUnknown;
      setNotice(text === "" ? null : { text });
    });

  /** After cancelling or restoring the whole session. */
  function chargesText(before: Attendee[], after: Attendee[]): string {
    const ids = (attendees: Attendee[]) =>
      attendees.map(({ charge_id }) => charge_id).filter((id) => id !== null);
    const [old, current] = [ids(before), ids(after)];
    if (cancelled) return current.some((id) => !old.includes(id)) ? agenda.chargesCreated : "";
    return [
      old.some((id) => !current.includes(id)) && agenda.chargesCancelled,
      current.length > 0 && agenda.chargesKept,
    ]
      .filter(Boolean)
      .join(" ");
  }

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
          {service && (
            <>
              <dt>{fields.service}</dt>
              <dd>
                <bdi>{service.name}</bdi>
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
        service={service}
        attendees={session.attendees}
        locked={cancelled}
        notice={notice}
        onNotice={setNotice}
        onChange={(change) =>
          setSession((shown) => ({ ...shown, attendees: change(shown.attendees) }))
        }
      />
    </>
  );
}

interface AttendeesProps {
  sessionId: string;
  service: Service | null;
  attendees: Attendee[];
  /** The attendance of a cancelled session cannot change. */
  locked: boolean;
  notice: ChargeNotice | null;
  onNotice: (notice: ChargeNotice | null) => void;
  onChange: (change: (attendees: Attendee[]) => Attendee[]) => void;
}

function Attendees(props: AttendeesProps) {
  const { sessionId, service, attendees, locked, notice, onNotice, onChange } = props;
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

  function noChargeText(): string {
    if (!service) return agenda.noChargeWithoutService;
    if (service.default_price_agorot === 0) return agenda.noChargeWithoutPrice;
    return agenda.noCharge;
  }

  function announceOwed({ client_name: name, charge_id: chargeId }: Attendee) {
    onNotice({ name, chargeId, text: chargeId ? agenda.chargeCreated : noChargeText() });
  }

  async function add(clientId: string) {
    onNotice(null);
    const added = await addAttendee(sessionId, clientId);
    show(added);
    announceOwed(added);
  }

  async function mark(before: Attendee, value: Attendance) {
    onNotice(null);
    const after = await setAttendance(sessionId, before.client_id, value);
    show(after);
    const { client_name: name, charge_id: chargeId } = after;
    if (value !== "absent") {
      if (before.attendance === "absent" && !before.charge_id) announceOwed(after);
    } else if (chargeId) {
      // The API keeps a charge only when it has payments.
      onNotice({ name, chargeId, text: agenda.chargeKept });
    } else if (before.charge_id) {
      onNotice({ name, text: agenda.chargeCancelled });
    }
  }

  async function remove({ client_id: clientId, client_name: name, charge_id }: Attendee) {
    onNotice(null);
    await removeAttendee(sessionId, clientId);
    onChange((shown) => shown.filter(({ client_id }) => client_id !== clientId));
    // The button is gone: keyboard users continue from the top of the list.
    heading.current?.focus();
    if (!charge_id) return;
    // The answer is empty: only the charge itself tells whether it was cancelled.
    const charge = await getCharge(charge_id).catch(() => null);
    if (charge?.status === "void") onNotice({ name, text: agenda.chargeCancelled });
    else {
      const text = charge ? agenda.chargeKept : agenda.chargeUnknown;
      onNotice({ name, chargeId: charge_id, text });
    }
  }

  return (
    <section className="panel">
      <h2 ref={heading} tabIndex={-1}>
        {agenda.attendees}
      </h2>
      <p role="status" className="summary">
        {attendees.length > 0 ? summary : agenda.noAttendees}
      </p>
      {/* Always present: screen readers announce changes inside an existing region. */}
      <p role="status" aria-live="polite" className="notice">
        {notice && (
          <>
            {notice.name && (
              <>
                <bdi>{notice.name}</bdi>
                {": "}
              </>
            )}
            {notice.text}
            {notice.chargeId && (
              <>
                {" "}
                <Link to={`/payments/charges/${notice.chargeId}`}>{agenda.toCharge}</Link>
              </>
            )}
          </>
        )}
      </p>
      {attendees.length > 0 && (
        <ul className="attendees">
          {attendees.map((attendee) => (
            <AttendeeRow
              key={attendee.client_id}
              attendee={attendee}
              locked={locked}
              onSet={(value) => mark(attendee, value)}
              onRemove={() => remove(attendee)}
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
              onAdd={add}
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
  const { client_name: name, attendance: current, charge_id: chargeId } = attendee;

  return (
    <li>
      <p className="attendee-name">
        <bdi>{name}</bdi>
        <AttendanceChip attendance={current} />
        {chargeId && (
          <Link to={`/payments/charges/${chargeId}`} aria-label={`${agenda.toCharge}: ${name}`}>
            {agenda.toCharge}
          </Link>
        )}
      </p>
      {/* Nothing is owed, but the API never cancels a charge that has payments. */}
      {chargeId && (locked || current === "absent") && (
        <p className="hint">{agenda.reviewCharge}</p>
      )}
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
