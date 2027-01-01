import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { type Balance, listBalances } from "../api/charges";
import { FormField } from "../components/FormField";
import { AddIcon } from "../components/icons";
import { Loader } from "../components/Loader";
import { Amount } from "../components/Money";
import { sumAgorot } from "../format/money";
import { useStrings } from "../i18n";

export function PaymentsScreen() {
  const { shell, payments } = useStrings();
  const [params, setParams] = useSearchParams();
  const onlyUnpaid = params.get("unpaid") === "1";
  // Never in the address: it is the name of a client.
  const [search, setSearch] = useState("");

  return (
    <>
      <div className="list-header">
        <h1>{shell.payments}</h1>
        <Link to="/payments/new" className="button primary">
          <AddIcon />
          {payments.addCharge}
        </Link>
      </div>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={onlyUnpaid}
          onChange={(event) =>
            setParams(event.target.checked ? { unpaid: "1" } : {}, { replace: true })
          }
        />
        {payments.onlyUnpaid}
      </label>
      {/* The key starts a new list, so a late answer to the other filter is ignored. */}
      <Loader key={String(onlyUnpaid)} load={() => listBalances(onlyUnpaid)}>
        {(balances) =>
          balances.length > 0 ? (
            <Balances balances={balances} search={search} onSearch={setSearch} />
          ) : (
            <NoBalance onlyUnpaid={onlyUnpaid} />
          )
        }
      </Loader>
    </>
  );
}

function NoBalance({ onlyUnpaid }: { onlyUnpaid: boolean }) {
  const { payments } = useStrings();
  return (
    <div className="empty">
      <p>{onlyUnpaid ? payments.nobodyOwes : payments.noBalances}</p>
      <Link to={onlyUnpaid ? "/payments" : "/payments/new"} className="button">
        {onlyUnpaid ? payments.showEveryone : payments.addCharge}
      </Link>
    </div>
  );
}

interface BalancesProps {
  balances: Balance[];
  search: string;
  onSearch: (search: string) => void;
}

function Balances({ balances, search, onSearch }: BalancesProps) {
  const { payments, fields } = useStrings();
  const wanted = search.trim().toLowerCase();
  const shown = balances
    .filter(({ client_name }) => client_name.toLowerCase().includes(wanted))
    .sort(byUrgency);

  return (
    <>
      {/* About every client, whatever is searched. */}
      <dl className="totals">
        <Total
          label={payments.dueNow}
          color="due-now"
          amounts={balances.map((one) => one.due_now_agorot)}
        />
        <Total
          label={payments.totalOverdue}
          color="late"
          amounts={balances.map((one) => one.overdue_agorot)}
        />
        <Total
          label={payments.expected}
          color="upcoming"
          amounts={balances.map((one) => one.upcoming_agorot)}
        />
      </dl>
      <FormField
        label={payments.search}
        type="search"
        autoComplete="off"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
      />
      {/* Always present: screen readers announce changes inside an existing region. */}
      <div role="status">{shown.length === 0 && <p className="empty">{payments.noMatch}</p>}</div>
      {shown.length > 0 && (
        <div className="balances">
          {/* Each row repeats these labels for screen readers. */}
          <div className="balance balance-head" aria-hidden="true">
            <span className="balance-name">{fields.client}</span>
            <span>{payments.dueNow}</span>
            <span>{payments.overdue}</span>
            <span>{payments.expected}</span>
          </div>
          <ul>
            {shown.map((balance) => (
              <li key={balance.client_id}>
                <BalanceRow balance={balance} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** The largest late amount first, then the largest amount due now, then the name. */
function byUrgency(one: Balance, other: Balance): number {
  return (
    other.overdue_agorot - one.overdue_agorot ||
    other.due_now_agorot - one.due_now_agorot ||
    one.client_name.localeCompare(other.client_name, "he")
  );
}

interface TotalProps {
  label: string;
  color: "due-now" | "late" | "upcoming";
  amounts: number[];
}

function Total({ label, color, amounts }: TotalProps) {
  return (
    <div className={`total-${color}`}>
      <dt>{label}</dt>
      <dd>
        <Amount agorot={sumAgorot(amounts)} />
      </dd>
    </div>
  );
}

function BalanceRow({ balance }: { balance: Balance }) {
  const { payments } = useStrings();
  return (
    <Link to={`/payments/clients/${balance.client_id}`} className="balance">
      {/* Typed by the user in any language: isolate its direction. */}
      <span className="balance-name">
        <bdi>{balance.client_name}</bdi>
      </span>
      <Cell label={payments.dueNow} agorot={balance.due_now_agorot} />
      <Cell label={payments.overdue} agorot={balance.overdue_agorot} late />
      <Cell label={payments.expected} agorot={balance.upcoming_agorot} />
    </Link>
  );
}

function Cell({ label, agorot, late = false }: { label: string; agorot: number; late?: boolean }) {
  const start = `${label}: `;
  return (
    <span className={late ? "late" : undefined}>
      <span className="visually-hidden">{start}</span>
      <Amount agorot={agorot} />
    </span>
  );
}
