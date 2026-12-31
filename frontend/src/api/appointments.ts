import { deletePrivate, getPrivate, patchPrivate, postPrivate } from "./client";
import { allPages } from "./records";

/** The most the API returns in one call. */
const PAGE_SIZE = 100;

/** What the user edits. The names are the API's: they are sent as they are. */
export interface AppointmentValues {
  title: string | null;
  /** Null only for a session saved before the service was required. */
  service_id: string | null;
  starts_at: string;
  ends_at: string;
  note: string | null;
}

/** The API requires a service, and names the session after it when there is no title. */
export interface NewAppointment extends Omit<AppointmentValues, "title"> {
  title?: string;
  service_id: string;
}

export interface Appointment extends AppointmentValues {
  id: string;
  service_name: string | null;
  /** The title, or else the name of the service. Null only for an old session with neither. */
  display_title: string | null;
}

export type Attendance = "expected" | "present" | "absent";

export interface Attendee {
  client_id: string;
  client_name: string;
  attendance: Attendance;
  /** The active charge the API created for this client in this session. */
  charge_id: string | null;
}

/** In the agenda, without the charges. */
export interface AgendaAppointment extends Appointment {
  attendees: Omit<Attendee, "charge_id">[];
}

export interface AppointmentDetail extends Appointment {
  attendees: Attendee[];
  /** Already paid on the charges of this session, former attendees included. */
  paid_agorot: number;
}

// The ids can come from the address bar: each must stay one segment of the path.
const one = (id: string) => `/appointments/${encodeURIComponent(id)}`;
const attendee = (id: string, clientId: string) =>
  `${one(id)}/attendees/${encodeURIComponent(clientId)}`;

/** Every appointment that overlaps the period, by start time. */
export function listAppointments({ from, to }: { from: string; to: string }) {
  const period = new URLSearchParams({ from, to });
  return allPages(PAGE_SIZE, (offset) =>
    getPrivate<AgendaAppointment[]>(`/appointments?${period}&limit=${PAGE_SIZE}&offset=${offset}`),
  );
}

export function getAppointment(id: string): Promise<AppointmentDetail> {
  return getPrivate(one(id));
}

export function createAppointment(values: NewAppointment): Promise<Appointment> {
  return postPrivate("/appointments", values);
}

/** Only the fields in `changes` are sent, so the others stay as they are. */
export function updateAppointment(
  id: string,
  changes: Partial<AppointmentValues>,
): Promise<Appointment> {
  return patchPrivate(one(id), changes);
}

/** For good. The API also voids the automatic charges that have no payment. */
export function deleteAppointment(id: string): Promise<void> {
  return deletePrivate(one(id));
}

/** For a client who is already there, the API changes nothing and returns the attendee. */
export function addAttendee(id: string, clientId: string): Promise<Attendee> {
  return postPrivate(`${one(id)}/attendees`, { client_id: clientId });
}

export function setAttendance(
  id: string,
  clientId: string,
  attendance: Attendance,
): Promise<Attendee> {
  return patchPrivate(attendee(id, clientId), { attendance });
}

export function removeAttendee(id: string, clientId: string): Promise<void> {
  return deletePrivate(attendee(id, clientId));
}
