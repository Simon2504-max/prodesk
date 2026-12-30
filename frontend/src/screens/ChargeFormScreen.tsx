import { useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { type ChargeValues, createCharge, updateCharge } from "../api/charges";
import { type Client, clients, listActive, type Service, services } from "../api/records";
import { FormField } from "../components/FormField";
import { Loader } from "../components/Loader";
import { changedFields } from "../components/RecordForm";
import type { ListState } from "../components/RecordList";
import { ValidatedForm } from "../components/ValidatedForm";
import { formatShekels, parseShekels, plainShekels } from "../format/money";
import { useStrings } from "../i18n";
import {
  checkAmount,
  checkChargePeriod,
  checkDescription,
  checkOptionalDate,
} from "../records/chargeValidation";
import { loadCharge, type LoadedCharge } from "./ChargeScreen";

export function NewChargeScreen() {
  const { payments } = useStrings();
  const [params] = useSearchParams();
  const asked = params.get("client") ?? "";
  return (
    <div className="record">
      <Link
        to={asked ? `/payments/clients/${encodeURIComponent(asked)}` : "/payments"}
        className="back"
      >
        {asked ? payments.backToClient : payments.back}
      </Link>
      <Loader load={() => Promise.all([listActive(clients), listActive(services)])}>
        {([activeClients, activeServices]) => (
          <ChargeForm
            loaded={null}
            clientChoices={activeClients}
            serviceChoices={activeServices}
            // An archived or unknown client is not a choice: the user picks another one.
            firstClientId={activeClients.some(({ id }) => id === asked) ? asked : ""}
          />
        )}
      </Loader>
    </div>
  );
}

export function EditChargeScreen() {
  const { payments } = useStrings();
  const { id = "" } = useParams();
  return (
    <div className="record">
      <Link to={`/payments/charges/${encodeURIComponent(id)}`} className="back">
        {payments.backToCharge}
      </Link>
      <Loader key={id} load={() => loadCharge(id)}>
        {(loaded) =>
          // The API refuses to change a void charge: its own screen shows that it is void.
          loaded.charge.status === "void" ? (
            <Navigate to={`/payments/charges/${loaded.charge.id}`} replace />
          ) : (
            <ChargeForm
              loaded={loaded}
              clientChoices={[]}
              serviceChoices={[]}
              firstClientId={loaded.client.id}
            />
          )
        }
      </Loader>
    </div>
  );
}

interface FormProps {
  /** The charge to edit, or null for a new one. */
  loaded: LoadedCharge | null;
  clientChoices: Client[];
  serviceChoices: Service[];
  firstClientId: string;
}

function ChargeForm({ loaded, clientChoices, serviceChoices, firstClientId }: FormProps) {
  const strings = useStrings();
  const navigate = useNavigate();
  const charge = loaded?.charge;
  const [clientId, setClientId] = useState(firstClientId);
  const [serviceId, setServiceId] = useState("");
  const [description, setDescription] = useState(charge?.description ?? "");
  const [amount, setAmount] = useState(charge ? plainShekels(charge.amount_agorot) : "");
  const [dueDate, setDueDate] = useState(charge?.due_date ?? "");
  const [monthly, setMonthly] = useState((charge?.period_start ?? null) !== null);
  const [periodStart, setPeriodStart] = useState(charge?.period_start ?? "");
  const [periodEnd, setPeriodEnd] = useState(charge?.period_end ?? "");
  const [checked, setChecked] = useState(false);

  const paid = charge?.paid_agorot ?? 0;
  const period = monthly ? checkChargePeriod(periodStart, periodEnd) : { start: null, end: null };
  const problems = {
    client: clientId === "" ? ("clientRequired" as const) : null,
    description: checkDescription(description),
    amount: checkAmount(amount, paid),
    dueDate: checkOptionalDate(dueDate),
    periodStart: period.start,
    periodEnd: period.end,
  };
  const error = (field: keyof typeof problems) => {
    const problem = checked && problems[field];
    return problem && strings.validation[problem];
  };

  function chooseService(id: string) {
    setServiceId(id);
    const service = serviceChoices.find((one) => one.id === id);
    if (!service) return;
    setDescription(service.name);
    setAmount(plainShekels(service.default_price_agorot));
  }

  async function send() {
    const amount_agorot = parseShekels(amount);
    if (amount_agorot === null) throw new Error("The amount was not validated");
    const values: ChargeValues = {
      description: description.trim(),
      amount_agorot,
      due_date: dueDate || null,
      period_start: monthly ? periodStart : null,
      period_end: monthly ? periodEnd : null,
    };
    let id: string;
    if (charge) {
      id = charge.id;
      const changes = changedFields<ChargeValues>(charge, values);
      if (Object.keys(changes).length > 0) await updateCharge(id, changes);
    } else {
      ({ id } = await createCharge({
        client_id: clientId,
        service_id: serviceId || null,
        ...values,
      }));
    }
    const state: ListState = { saved: true };
    // Replaces the form, so that going back does not open it again.
    await navigate(`/payments/charges/${id}`, { state, replace: true });
  }

  const { fields, payments } = strings;
  const amountHint =
    paid > 0 ? `${payments.alreadyPaid} ${formatShekels(paid)}` : payments.amountHint;

  return (
    <>
      <h1>{charge ? payments.editCharge : payments.addCharge}</h1>
      <ValidatedForm
        submitLabel={strings.records.save}
        sendingLabel={strings.records.saving}
        validate={() => {
          setChecked(true);
          return Object.values(problems).every((problem) => problem === null);
        }}
        send={send}
      >
        {loaded ? (
          <dl className="details">
            <dt>{fields.client}</dt>
            <dd>
              <bdi>{loaded.client.name}</bdi>
            </dd>
            <dt>{fields.service}</dt>
            <dd>
              <bdi>{loaded.service?.name ?? strings.agenda.noService}</bdi>
            </dd>
          </dl>
        ) : (
          <>
            <FormField
              kind="select"
              label={fields.client}
              hint={clientChoices.length === 0 ? payments.noClients : undefined}
              error={error("client")}
              name="client"
              required
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
            >
              <option value="">{strings.agenda.chooseClient}</option>
              {clientChoices.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </FormField>
            <FormField
              kind="select"
              label={fields.service}
              name="service"
              value={serviceId}
              onChange={(event) => chooseService(event.target.value)}
            >
              <option value="">{strings.agenda.noService}</option>
              {serviceChoices.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </FormField>
          </>
        )}
        <FormField
          label={fields.description}
          error={error("description")}
          name="description"
          autoComplete="off"
          required
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        {/* Text, not type="number": the browser would turn the amount into a decimal number. */}
        <FormField
          label={fields.amount}
          hint={amountHint}
          error={error("amount")}
          inputMode="decimal"
          name="amount"
          autoComplete="off"
          dir="ltr"
          required
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
        <FormField
          label={fields.dueDate}
          error={error("dueDate")}
          type="date"
          name="due_date"
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
        />
        <label className="checkbox">
          <input
            type="checkbox"
            role="switch"
            checked={monthly}
            onChange={(event) => setMonthly(event.target.checked)}
          />
          {payments.monthlyFee}
        </label>
        {monthly && (
          <div className="field-pair">
            <FormField
              label={fields.periodStart}
              error={error("periodStart")}
              type="date"
              name="period_start"
              required
              value={periodStart}
              onChange={(event) => setPeriodStart(event.target.value)}
            />
            <FormField
              label={fields.periodEnd}
              error={error("periodEnd")}
              type="date"
              name="period_end"
              required
              value={periodEnd}
              onChange={(event) => setPeriodEnd(event.target.value)}
            />
          </div>
        )}
      </ValidatedForm>
    </>
  );
}
