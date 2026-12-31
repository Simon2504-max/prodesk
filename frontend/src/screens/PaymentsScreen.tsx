import { Link, useSearchParams } from "react-router";
import { type Balance, listBalances } from "../api/charges";
import { AddIcon } from "../components/icons";
import { Loader } from "../components/Loader";
import { AmountLine, Money } from "../components/Money";
import { PaymentChip, type PaymentChipStatus } from "../components/StatusChip";
import { sumAgorot } from "../format/money";
import { useStrings } from "../i18n";

export function PaymentsScreen() {
  const { shell, payments } = useStrings();
  const [params, setParams] = useSearchParams();
  const onlyUnpaid = params.get("unpaid") === "1";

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
            <Balances balances={balances} />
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

function Balances({ balances }: { balances: Balance[] }) {
  const { payments } = useStrings();
  return (
    <>
      <dl className="totals">
        <div className="total-main">
          <dt>{payments.totalDueNow}</dt>
          <dd>
            <Money agorot={sumAgorot(balances.map((one) => one.due_now_agorot))} />
          </dd>
        </div>
        <div>
          <dt>{payments.totalOverdue}</dt>
          <dd>
            <Money agorot={sumAgorot(balances.map((one) => one.overdue_agorot))} />
          </dd>
        </div>
        <div className="quiet">
          <dt>{payments.upcoming}</dt>
          <dd>
            <Money agorot={sumAgorot(balances.map((one) => one.upcoming_agorot))} />
          </dd>
        </div>
      </dl>
      <ul className="cards">
        {balances.map((balance) => (
          <li key={balance.client_id}>
            <BalanceCard balance={balance} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** Being late matters more than having paid a part. */
function balanceStatus(balance: Balance): PaymentChipStatus {
  if (balance.overdue_agorot > 0) return "late";
  if (balance.remaining_agorot === 0) return "allPaid";
  // "Unpaid" would read as money already owed.
  if (balance.due_now_agorot === 0) return "upcoming";
  return balance.total_paid_agorot > 0 ? "partial" : "unpaid";
}

function BalanceCard({ balance }: { balance: Balance }) {
  const { payments } = useStrings();
  return (
    <Link to={`/payments/clients/${balance.client_id}`} className="card payment-card">
      {/* Typed by the user in any language: isolate its direction. */}
      <p className="card-title">
        <bdi>{balance.client_name}</bdi>
      </p>
      <p className="amount">
        <Money agorot={balance.due_now_agorot} />
      </p>
      <p>{payments.dueNow}</p>
      {balance.overdue_agorot > 0 && (
        <AmountLine label={payments.overdue} agorot={balance.overdue_agorot} />
      )}
      <AmountLine label={payments.paid} agorot={balance.total_paid_agorot} />
      {balance.upcoming_agorot > 0 && (
        <div className="quiet">
          <AmountLine label={payments.upcoming} agorot={balance.upcoming_agorot} />
        </div>
      )}
      <PaymentChip status={balanceStatus(balance)} />
    </Link>
  );
}
