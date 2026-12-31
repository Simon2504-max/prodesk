import { useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import {
  addPayment,
  type ChargeDetail,
  getCharge,
  type Payment,
  type PaymentValues,
  voidCharge,
  voidPayment,
} from "../api/charges";
import { type ApiErrorKind, errorKind } from "../api/errors";
import { type Client, clients, type Service, services } from "../api/records";
import { ConfirmAction } from "../components/ConfirmAction";
import { FormField } from "../components/FormField";
import { Loader } from "../components/Loader";
import { LoadFailure } from "../components/LoadFailure";
import { Money } from "../components/Money";
import type { ListState } from "../components/RecordList";
import { ReviewNote } from "../components/ReviewNote";
import { ChargeChips, PaymentChip } from "../components/StatusChip";
import { ValidatedForm } from "../components/ValidatedForm";
import { formatDay, today } from "../format/datetime";
import { formatShekels, parseShekels, plainShekels } from "../format/money";
import { useStrings } from "../i18n";
import {
  checkAmount,
  checkMethod,
  checkPaidOn,
  checkPaymentNote,
} from "../records/chargeValidation";

export interface LoadedCharge {
  charge: ChargeDetail;
  client: Client;
  service: Service | null;
}

/** A charge only carries ids: the names come from the client and the service. */
export async function loadCharge(id: string): Promise<LoadedCharge> {
  const charge = await getCharge(id);
  const [client, service] = await Promise.all([
    clients.get(charge.client_id),
    charge.service_id === null ? null : services.get(charge.service_id),
  ]);
  return { charge, client, service };
}

export function ChargeScreen() {
  const { id = "" } = useParams();
  return (
    <div className="record">
      <Loader key={id} load={() => loadCharge(id)}>
        {(loaded) => <ChargeContent {...loaded} />}
      </Loader>
    </div>
  );
}

function ChargeContent({ charge: loaded, client, service }: LoadedCharge) {
  const { payments, records } = useStrings();
  const state = useLocation().state as ListState | null;
  const [charge, setCharge] = useState(loaded);
  const [notice, setNotice] = useState(state?.saved ? records.saved : null);
  // Why the amounts on the screen could not be brought up to date, if they could not.
  const [outdated, setOutdated] = useState<ApiErrorKind | null>(null);
  const lastReload = useRef(0);
  const history = useRef<HTMLHeadingElement>(null);
  const voided = charge.status === "void";

  /** The API computes the amounts: they are read again, never guessed. Never rejects. */
  async function reload() {
    lastReload.current += 1;
    const turn = lastReload.current;
    try {
      const fresh = await getCharge(charge.id);
      if (turn !== lastReload.current) return;
      setCharge(fresh);
      setOutdated(null);
    } catch (error) {
      if (turn === lastReload.current) setOutdated(errorKind(error));
    }
  }

  async function change(action: () => Promise<unknown>, done: string) {
    setNotice(null);
    try {
      await action();
    } catch (error) {
      // The charge changed elsewhere, or the answer was lost: show what is really recorded.
      if (["conflict", "network"].includes(errorKind(error))) await reload();
      throw error;
    }
    await reload();
    setNotice(done);
    // The button or the form may be gone: keyboard users continue from the list.
    history.current?.focus();
  }

  return (
    <>
      <Link to={`/payments/clients/${client.id}`} className="back">
        {payments.backToClient}
      </Link>
      {/* Always present: screen readers announce changes inside an existing region. */}
      <p role="status" className="notice">
        {notice}
      </p>
      <section className={voided ? "panel voided" : "panel"}>
        <h1>
          <bdi>{charge.description}</bdi>
        </h1>
        <ChargeChips charge={charge} />
        {charge.source === "auto" && <p className="hint">{payments.automatic}</p>}
        <ReviewNote charge={charge} />
        <ChargeDetails charge={charge} client={client} service={service} />
        {!voided && !outdated && (
          <div className="actions">
            <Link to={`/payments/charges/${charge.id}/edit`} className="button">
              {payments.editCharge}
            </Link>
            {charge.paid_agorot === 0 ? (
              <ConfirmAction
                label={payments.voidCharge}
                question={payments.voidChargeQuestion}
                action={() => change(() => voidCharge(charge.id), payments.chargeVoided)}
              />
            ) : (
              <p className="hint">{payments.voidPaymentsFirst}</p>
            )}
          </div>
        )}
      </section>
      {outdated && (
        <section className="panel">
          <p>{payments.outdated}</p>
          <LoadFailure failure={outdated} onRetry={reload} />
        </section>
      )}
      <section className="panel">
        <h2 ref={history} tabIndex={-1}>
          {payments.history}
        </h2>
        {charge.payments.length > 0 ? (
          <ul className="payments">
            {charge.payments.map((payment) => (
              <PaymentRow
                key={payment.id}
                payment={payment}
                locked={outdated !== null}
                onVoid={() => change(() => voidPayment(payment.id), payments.paymentVoided)}
              />
            ))}
          </ul>
        ) : (
          <p>{payments.noPayments}</p>
        )}
        {!voided && !outdated && charge.remaining_agorot > 0 && (
          <PaymentForm
            remaining={charge.remaining_agorot}
            proposed={charge.payments.length === 0}
            onAdd={(values) => change(() => addPayment(charge.id, values), payments.paymentSaved)}
          />
        )}
      </section>
    </>
  );
}

function ChargeDetails({ charge, client, service }: LoadedCharge) {
  const { fields, payments } = useStrings();
  const { period_start: start, period_end: end } = charge;
  const period = start !== null && end !== null ? `${formatDay(start)} – ${formatDay(end)}` : null;
  return (
    <dl className="details">
      <dt>{fields.client}</dt>
      <dd>
        <bdi>{client.name}</bdi>
      </dd>
      {service && (
        <>
          <dt>{fields.service}</dt>
          <dd>
            <bdi>{service.name}</bdi>
          </dd>
        </>
      )}
      <dt>{fields.amount}</dt>
      <dd className="amount">
        <Money agorot={charge.amount_agorot} />
      </dd>
      {charge.status === "active" && (
        <>
          <dt>{payments.paid}</dt>
          <dd>
            <Money agorot={charge.paid_agorot} />
          </dd>
          <dt>{payments.remaining}</dt>
          <dd>
            <Money agorot={charge.remaining_agorot} />
          </dd>
        </>
      )}
      {charge.due_date !== null && (
        <>
          <dt>{fields.dueDate}</dt>
          <dd>{formatDay(charge.due_date)}</dd>
        </>
      )}
      {period !== null && (
        <>
          <dt>{payments.period}</dt>
          <dd>{period}</dd>
        </>
      )}
    </dl>
  );
}

interface RowProps {
  payment: Payment;
  locked: boolean;
  onVoid: () => Promise<void>;
}

function PaymentRow({ payment, locked, onVoid }: RowProps) {
  const { payments } = useStrings();
  const voided = payment.status === "void";
  const day = formatDay(payment.paid_on);
  return (
    <li className={voided ? "payment voided" : "payment"}>
      <p className="payment-main">
        <span className="amount">
          <Money agorot={payment.amount_agorot} />
        </span>
        <span>{day}</span>
        {voided && <PaymentChip status="void" />}
      </p>
      {payment.method !== null && (
        <p>
          <bdi>{payment.method}</bdi>
        </p>
      )}
      {payment.note !== null && (
        <p>
          <bdi>{payment.note}</bdi>
        </p>
      )}
      {!voided && !locked && (
        <ConfirmAction
          label={payments.voidPayment}
          about={`${formatShekels(payment.amount_agorot)}, ${day}`}
          question={payments.voidPaymentQuestion}
          action={onVoid}
        />
      )}
    </li>
  );
}

interface FormProps {
  remaining: number;
  /** Shows a button that leads to the form, when there is no payment yet. */
  proposed: boolean;
  onAdd: (values: PaymentValues) => Promise<void>;
}

function PaymentForm({ remaining, proposed, onAdd }: FormProps) {
  const strings = useStrings();
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState("");
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const form = useRef<HTMLDivElement>(null);

  const problems = {
    amount: checkAmount(amount),
    paidOn: checkPaidOn(paidOn),
    method: checkMethod(method),
    note: checkPaymentNote(note),
  };
  const error = (field: keyof typeof problems) => {
    const problem = checked && problems[field];
    return problem && strings.validation[problem];
  };

  async function send() {
    const amount_agorot = parseShekels(amount);
    if (amount_agorot === null) throw new Error("The amount was not validated");
    await onAdd({
      amount_agorot,
      paid_on: paidOn,
      method: method.trim() || null,
      note: note.trim() || null,
    });
    setAmount("");
    setPaidOn(today());
    setMethod("");
    setNote("");
    setChecked(false);
  }

  return (
    <div ref={form}>
      {proposed && (
        <button
          type="button"
          className="fill"
          onClick={() => form.current?.querySelector("input")?.focus()}
        >
          {strings.payments.firstPayment}
        </button>
      )}
      <ValidatedForm
        submitLabel={strings.payments.addPayment}
        sendingLabel={strings.payments.adding}
        messages={{ network: strings.payments.connectionLost }}
        validate={() => {
          setChecked(true);
          return Object.values(problems).every((problem) => problem === null);
        }}
        send={send}
      >
        {/* Text, not type="number": the browser would turn the amount into a decimal number. */}
        <FormField
          label={strings.fields.amount}
          hint={strings.payments.amountHint}
          error={error("amount")}
          inputMode="decimal"
          name="amount"
          autoComplete="off"
          dir="ltr"
          required
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
        <button
          type="button"
          className="fill"
          onClick={() => setAmount(plainShekels(remaining))}
        >
          {strings.payments.payRemaining}
        </button>
        <FormField
          label={strings.fields.paidOn}
          error={error("paidOn")}
          type="date"
          name="paid_on"
          max={today()}
          required
          value={paidOn}
          onChange={(event) => setPaidOn(event.target.value)}
        />
        <FormField
          label={strings.fields.method}
          hint={strings.payments.sensitiveHint}
          error={error("method")}
          name="method"
          autoComplete="off"
          value={method}
          onChange={(event) => setMethod(event.target.value)}
        />
        <FormField
          kind="multiline"
          label={strings.fields.note}
          hint={strings.payments.sensitiveHint}
          error={error("note")}
          name="note"
          autoComplete="off"
          rows={3}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </ValidatedForm>
    </div>
  );
}
