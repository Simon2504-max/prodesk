import { getPrivate, patchPrivate, postPrivate } from "./client";
import { allPages } from "./records";

/** The most the API returns in one call. */
export const CHARGES_PAGE_SIZE = 100;

/** What the user can still edit later. The names are the API's: they are sent as they are. */
export interface ChargeValues {
  description: string;
  amount_agorot: number;
  /** Calendar days, written 2027-01-03, without a time zone. */
  due_date: string | null;
  period_start: string | null;
  period_end: string | null;
}

export interface NewCharge extends ChargeValues {
  client_id: string;
  service_id: string | null;
}

export interface Charge extends NewCharge {
  id: string;
  paid_agorot: number;
  remaining_agorot: number;
  payment_status: "unpaid" | "partial" | "paid";
  overdue: boolean;
  /** Automatic charges are created by the API when a client is added to a session. */
  source: "manual" | "auto";
  status: "active" | "void";
}

export interface PaymentValues {
  amount_agorot: number;
  paid_on: string;
  method: string | null;
  note: string | null;
}

export interface Payment extends PaymentValues {
  id: string;
  status: "active" | "void";
}

export interface ChargeDetail extends Charge {
  payments: Payment[];
}

export interface Balance {
  client_id: string;
  client_name: string;
  total_paid_agorot: number;
  remaining_agorot: number;
  overdue_agorot: number;
}

// The ids can come from the address bar: each must stay one segment of the path.
const one = (id: string) => `/charges/${encodeURIComponent(id)}`;

/** Every client with an active charge, the most overdue first: the totals need them all. */
export function listBalances(onlyUnpaid: boolean): Promise<Balance[]> {
  return allPages(CHARGES_PAGE_SIZE, async (offset) => {
    const page = await getPrivate<Balance[]>(
      `/balances?only_unpaid=${onlyUnpaid}&limit=${CHARGES_PAGE_SIZE}&offset=${offset}`,
    );
    return page.map((balance) => ({ ...balance, id: balance.client_id }));
  });
}

interface ChargeListOptions {
  clientId: string;
  includeVoid: boolean;
  offset: number;
}

/** One page of the charges of a client, by due date. */
export function listCharges({ clientId, includeVoid, offset }: ChargeListOptions) {
  const query = new URLSearchParams({
    client_id: clientId,
    include_void: String(includeVoid),
    limit: String(CHARGES_PAGE_SIZE),
    offset: String(offset),
  });
  return getPrivate<Charge[]>(`/charges?${query}`);
}

export function getCharge(id: string): Promise<ChargeDetail> {
  return getPrivate(one(id));
}

export function createCharge(values: NewCharge): Promise<Charge> {
  return postPrivate("/charges", values);
}

/** Only the fields in `changes` are sent, so the others stay as they are. */
export function updateCharge(id: string, changes: Partial<ChargeValues>): Promise<Charge> {
  return patchPrivate(one(id), changes);
}

export function voidCharge(id: string): Promise<Charge> {
  return postPrivate(`${one(id)}/void`);
}

export function addPayment(chargeId: string, values: PaymentValues): Promise<Payment> {
  return postPrivate(`${one(chargeId)}/payments`, values);
}

export function voidPayment(id: string): Promise<Payment> {
  return postPrivate(`/payments/${encodeURIComponent(id)}/void`);
}
