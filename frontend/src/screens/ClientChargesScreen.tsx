import { Link, useParams, useSearchParams } from "react-router";
import { type Charge, CHARGES_PAGE_SIZE, listCharges } from "../api/charges";
import { type Client, clients } from "../api/records";
import { AddIcon } from "../components/icons";
import { Loader } from "../components/Loader";
import { AmountLine, Money } from "../components/Money";
import { PagedCards } from "../components/PagedCards";
import { ArchivedChip, ChargeChips } from "../components/StatusChip";
import { formatDay } from "../format/datetime";
import { useStrings } from "../i18n";

export function ClientChargesScreen() {
  const { payments } = useStrings();
  const { clientId = "" } = useParams();
  return (
    <>
      <Link to="/payments" className="back">
        {payments.back}
      </Link>
      <Loader key={clientId} load={() => clients.get(clientId)}>
        {(client) => <ClientCharges client={client} />}
      </Loader>
    </>
  );
}

function ClientCharges({ client }: { client: Client }) {
  const { payments } = useStrings();
  const [params, setParams] = useSearchParams();
  const includeVoid = params.get("void") === "1";
  const newCharge = `/payments/new?client=${client.id}`;
  // The API refuses a new charge for an archived client.
  const archived = client.archived_at !== null;

  return (
    <>
      <div className="list-header">
        <h1>
          {payments.chargesOf} <bdi>{client.name}</bdi>
        </h1>
        {!archived && (
          <Link to={newCharge} className="button primary">
            <AddIcon />
            {payments.addCharge}
          </Link>
        )}
      </div>
      {archived && (
        <>
          <ArchivedChip />
          <p className="hint">{payments.archivedHint}</p>
        </>
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={includeVoid}
          onChange={(event) =>
            setParams(event.target.checked ? { void: "1" } : {}, { replace: true })
          }
        />
        {payments.showVoid}
      </label>
      {/* The key starts a new list, so a late answer to the other filter is ignored. */}
      <PagedCards
        key={String(includeVoid)}
        pageSize={CHARGES_PAGE_SIZE}
        list={(offset) => listCharges({ clientId: client.id, includeVoid, offset })}
        empty={
          <div className="empty">
            <p>{payments.noCharges}</p>
            {!archived && (
              <Link to={newCharge} className="button">
                {payments.addCharge}
              </Link>
            )}
          </div>
        }
      >
        {(charge) => <ChargeCard charge={charge} />}
      </PagedCards>
    </>
  );
}

function ChargeCard({ charge }: { charge: Charge }) {
  const { payments, fields } = useStrings();
  const voided = charge.status === "void";
  const due = `${fields.dueDate}:`;
  return (
    <Link
      to={`/payments/charges/${charge.id}`}
      className={voided ? "card payment-card voided" : "card payment-card"}
    >
      {/* Typed by the user in any language: isolate its direction. */}
      <p className="card-title">
        <bdi>{charge.description}</bdi>
      </p>
      <p className="amount">
        <Money agorot={charge.amount_agorot} />
      </p>
      {!voided && (
        <>
          <AmountLine label={payments.paid} agorot={charge.paid_agorot} />
          <AmountLine label={payments.remaining} agorot={charge.remaining_agorot} />
        </>
      )}
      {charge.due_date !== null && (
        <p>
          {due} <span>{formatDay(charge.due_date)}</span>
        </p>
      )}
      <ChargeChips charge={charge} />
    </Link>
  );
}
