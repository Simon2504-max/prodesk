import type { AppointmentDetail, Attendee } from "../api/appointments";
import type { Client, Service } from "../api/records";

export const LESSON: Service = {
  id: "s1",
  name: "Demo service",
  default_price_agorot: 15_000,
  archived_at: null,
};

export const DANA = client("c1", "Dana Demo");
export const NOAM = client("c2", "Noam Demo");

function client(id: string, name: string): Client {
  return { id, name, phone: null, email: null, note: null, archived_at: null };
}

export function attendee(
  { id, name }: Client,
  attendance: Attendee["attendance"] = "expected",
  charge_id: string | null = null,
): Attendee {
  return { client_id: id, client_name: name, attendance, charge_id };
}

/** Sunday 3 January 2027, from 10:00 to 11:00 in Israel. */
export function session(changes: Partial<AppointmentDetail> = {}): AppointmentDetail {
  const shown = {
    id: "a1",
    title: "Demo session",
    service_id: null,
    service_name: null,
    starts_at: "2027-01-03T08:00:00Z",
    ends_at: "2027-01-03T09:00:00Z",
    note: null,
    status: "scheduled",
    attendees: [],
    ...changes,
  } satisfies Partial<AppointmentDetail>;
  // Like the API.
  return { display_title: shown.title ?? shown.service_name, ...shown };
}
