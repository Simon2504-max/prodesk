import { useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import {
  type AppointmentDetail,
  type AppointmentValues,
  createAppointment,
  getAppointment,
  updateAppointment,
} from "../api/appointments";
import { listActive, type Service, services } from "../api/records";
import { FormField } from "../components/FormField";
import { Loader } from "../components/Loader";
import { changedFields } from "../components/RecordForm";
import type { ListState } from "../components/RecordList";
import { ValidatedForm } from "../components/ValidatedForm";
import { addDays, isDate, today, weekStart } from "../format/datetime";
import { useStrings } from "../i18n";
import { checkService, checkTitle, periodFields, readPeriod } from "../records/appointmentValidation";
import { checkNote } from "../records/validation";

export function NewAppointmentScreen() {
  const { agenda } = useStrings();
  const [params] = useSearchParams();
  const asked = params.get("week") ?? "";
  const now = today();
  const sunday = weekStart(isDate(asked) ? asked : now);
  // Today when it is in the week that was on the screen, or else the first day of that week.
  const date = now >= sunday && now < addDays(sunday, 7) ? now : sunday;

  return (
    <div className="record">
      <Link to={`/agenda?week=${sunday}`} className="back">
        {agenda.back}
      </Link>
      <Loader load={() => listActive(services)}>
        {(choices) => <AppointmentForm session={null} choices={choices} firstDate={date} />}
      </Loader>
    </div>
  );
}

export function EditAppointmentScreen() {
  const { agenda } = useStrings();
  const { id = "" } = useParams();
  return (
    <div className="record">
      <Link to={`/agenda/${encodeURIComponent(id)}`} className="back">
        {agenda.backToSession}
      </Link>
      <Loader key={id} load={() => loadForEdit(id)}>
        {({ session, choices }) =>
          // The API refuses to change a cancelled session: its own screen explains why.
          session.status === "cancelled" ? (
            <Navigate to={`/agenda/${session.id}`} replace />
          ) : (
            <AppointmentForm session={session} choices={choices} firstDate="" />
          )
        }
      </Loader>
    </div>
  );
}

async function loadForEdit(id: string) {
  const [session, active] = await Promise.all([getAppointment(id), listActive(services)]);
  const { service_id } = session;
  // A service archived later stays on the session, so it must stay among the choices.
  const missing = service_id !== null && !active.some((service) => service.id === service_id);
  const choices = missing ? [...active, await services.get(service_id)] : active;
  return { session, choices };
}

interface FormProps {
  session: AppointmentDetail | null;
  choices: Service[];
  firstDate: string;
}

function AppointmentForm({ session, choices, firstDate }: FormProps) {
  const strings = useStrings();
  const navigate = useNavigate();
  const [title, setTitle] = useState(session?.title ?? "");
  const [serviceId, setServiceId] = useState(session?.service_id ?? "");
  const [when, setWhen] = useState(() =>
    session
      ? periodFields(session)
      : { date: firstDate, startTime: "", endTime: "", endsNextDay: false },
  );
  const [note, setNote] = useState(session?.note ?? "");
  const [checked, setChecked] = useState(false);

  const { period, problems: periodProblems } = readPeriod(when, session);
  const problems = {
    service: checkService(serviceId),
    title: checkTitle(title),
    note: checkNote(note),
    ...periodProblems,
  };
  const saved = session && periodFields(session);
  const booked = session !== null && session.attendees.length > 0;
  // Choosing the service of an old session creates charges, instead of changing them.
  const old = booked && session.service_id === null;
  const chargesFollow =
    booked &&
    !old &&
    (serviceId !== (session.service_id ?? "") ||
      when.date !== saved?.date ||
      when.startTime !== saved.startTime);
  const error = (field: keyof typeof problems) => {
    const problem = checked && problems[field];
    return problem && strings.validation[problem];
  };

  async function send() {
    if (!period) throw new Error("The period was not validated");
    const values = {
      service_id: serviceId,
      ...period,
      note: note.trim() || null,
    };
    const typedTitle = title.trim();
    let id: string;
    if (session) {
      id = session.id;
      const changes = changedFields<AppointmentValues>(session, {
        ...values,
        title: typedTitle || null,
      });
      if (Object.keys(changes).length > 0) await updateAppointment(id, changes);
    } else {
      ({ id } = await createAppointment(typedTitle ? { ...values, title: typedTitle } : values));
    }
    const state: ListState = { saved: true };
    // Replaces the form, so that going back does not open it again.
    await navigate(`/agenda/${id}`, { state, replace: true });
  }

  const heading = <h1>{session ? strings.agenda.edit : strings.agenda.add}</h1>;
  if (choices.length === 0) {
    return (
      <>
        {heading}
        <div className="empty">
          <p>{strings.agenda.noActiveServices}</p>
          <Link to="/services" className="button">
            {strings.agenda.toServices}
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      {heading}
      <ValidatedForm
        submitLabel={strings.records.save}
        sendingLabel={strings.records.saving}
        validate={() => {
          setChecked(true);
          return Object.values(problems).every((problem) => problem === null);
        }}
        send={send}
      >
        <FormField
          kind="select"
          label={strings.fields.service}
          error={error("service")}
          name="service"
          required
          value={serviceId}
          onChange={(event) => setServiceId(event.target.value)}
        >
          <option value="">{strings.agenda.chooseService}</option>
          {choices.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </FormField>
        <FormField
          label={strings.fields.title}
          error={error("title")}
          name="title"
          autoComplete="off"
          // What the session is called when this stays empty.
          placeholder={choices.find(({ id }) => id === serviceId)?.name}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <FormField
          label={strings.fields.date}
          error={error("date")}
          type="date"
          name="date"
          required
          value={when.date}
          onChange={(event) => setWhen({ ...when, date: event.target.value })}
        />
        <div className="field-pair">
          <FormField
            label={strings.fields.startTime}
            error={error("startTime")}
            type="time"
            name="start_time"
            required
            value={when.startTime}
            onChange={(event) => setWhen({ ...when, startTime: event.target.value })}
          />
          <FormField
            label={strings.fields.endTime}
            error={error("endTime")}
            type="time"
            name="end_time"
            required
            value={when.endTime}
            onChange={(event) => setWhen({ ...when, endTime: event.target.value })}
          />
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={when.endsNextDay}
            onChange={(event) => setWhen({ ...when, endsNextDay: event.target.checked })}
          />
          {strings.fields.endsNextDay}
        </label>
        {/* Always present: screen readers announce changes inside an existing region. */}
        <p role="status" aria-live="polite" className="hint">
          {old && strings.agenda.oldSessionCharges}
          {chargesFollow && strings.agenda.chargesFollow}
        </p>
        <FormField
          kind="multiline"
          label={strings.fields.note}
          hint={strings.clients.noteHint}
          error={error("note")}
          name="note"
          autoComplete="off"
          rows={4}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </ValidatedForm>
    </>
  );
}
