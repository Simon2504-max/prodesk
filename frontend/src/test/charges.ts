import type { Balance, ChargeDetail, Payment } from "../api/charges";
import { DANA } from "./appointments";

/** 150 shekels for January 2027, nothing paid yet. */
export function charge(changes: Partial<ChargeDetail> = {}): ChargeDetail {
  return {
    id: "h1",
    client_id: DANA.id,
    service_id: null,
    description: "Demo charge",
    amount_agorot: 15_000,
    paid_agorot: 0,
    remaining_agorot: 15_000,
    payment_status: "unpaid",
    overdue: false,
    upcoming: false,
    appointment_deleted: false,
    source: "manual",
    due_date: "2027-01-10",
    period_start: null,
    period_end: null,
    status: "active",
    payments: [],
    ...changes,
  };
}

export function payment(changes: Partial<Payment> = {}): Payment {
  return {
    id: "p1",
    amount_agorot: 7_500,
    paid_on: "2027-01-04",
    method: null,
    note: null,
    status: "active",
    ...changes,
  };
}

/** The same charge once half of it is paid. */
export const halfPaid = (changes: Partial<ChargeDetail> = {}) =>
  charge({
    paid_agorot: 7_500,
    remaining_agorot: 7_500,
    payment_status: "partial",
    payments: [payment()],
    ...changes,
  });

export function balance(changes: Partial<Balance> = {}): Balance {
  const row = {
    client_id: DANA.id,
    client_name: DANA.name,
    total_paid_agorot: 0,
    remaining_agorot: 15_000,
    overdue_agorot: 0,
    upcoming_agorot: 0,
    ...changes,
  };
  // Like the API.
  return { due_now_agorot: row.remaining_agorot - row.upcoming_agorot, ...row };
}
