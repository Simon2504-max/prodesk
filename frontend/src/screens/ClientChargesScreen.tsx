import { Link, useParams, useSearchParams } from "react-router";
import { type Charge, listCharges } from "../api/charges";
import { type Client, clients } from "../api/records";
import { AddIcon } from "../components/icons";
import { Loader } from "../components/Loader";
import { AmountLine, Money } from "../components/Money";
import { ReviewNote } from "../components/ReviewNote";
import { ArchivedChip, ChargeChips } from "../components/StatusChip";
import { formatDay } from "../format/datetime";
import { sumAgorot } from "../format/money";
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
      <Loader key={String(includeVoid)} load={() => listCharges(client.id, includeVoid)}>
        {(charges) =>
          charges.length > 0 ? (
            <Charges charges={charges} />
          ) : (
            <div className="empty">
              <p>{payments.noCharges}</p>
              {!archived && (
                <Link to={newCharge} className="button">
                  {payments.addCharge}
                </Link>
              )}
            </div>
          )
        }
      </Loader>
    </>
  );
}

function Charges({ charges }: { charges: Charge[] }) {
  const { payments } = useStrings();
  const upcoming = charges.filter((charge) => charge.upcoming);
  return (
    <>
      <ChargeSection
        heading={payments.dueNow}
        charges={charges.filter((charge) => !charge.upcoming)}
      />
      {upcoming.length > 0 && <ChargeSection heading={payments.upcoming} charges={upcoming} quiet />}
    </>
  );
}

interface SectionProps {
  heading: string;
  charges: Charge[];
  quiet?: boolean;
}

function ChargeSection({ heading, charges, quiet = false }: SectionProps) {
  const { payments } = useStrings();
  // Something can remain on a void charge, but nobody owes it.
  const owed = charges.filter(({ status }) => status === "active");
  const subtotal = sumAgorot(owed.map((charge) => charge.remaining_agorot));
  return (
    <section className={quiet ? "charges quiet" : "charges"} aria-label={heading}>
      <h2>{heading}</h2>
      <div className="subtotal">
        <AmountLine label={payments.subtotal} agorot={subtotal} />
      </div>
      {charges.length > 0 && (
        <ul className="cards">
          {charges.map((charge) => (
            <li key={charge.id}>
              <ChargeCard charge={charge} />
            </li>
          ))}
        </ul>
      )}
    </section>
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
      <ReviewNote charge={charge} />
    </Link>
  );
}
