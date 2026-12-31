import { formatShekels } from "../format/money";
import { useStrings } from "../i18n";

const DASH = "–";

/** An amount in agorot, shown in shekels. Isolated, so the sign stays on its side. */
export function Money({ agorot }: { agorot: number }) {
  return (
    <bdi dir="ltr" className="money">
      {formatShekels(agorot)}
    </bdi>
  );
}

/** The same, with a quiet dash for zero: what is owed stands out. */
export function Amount({ agorot }: { agorot: number }) {
  const { payments } = useStrings();
  if (agorot !== 0) return <Money agorot={agorot} />;
  return (
    <span className="zero">
      <span aria-hidden="true">{DASH}</span>
      <span className="visually-hidden">{payments.zero}</span>
    </span>
  );
}

export function AmountLine({ label, agorot }: { label: string; agorot: number }) {
  const start = `${label}:`;
  return (
    <p>
      {start} <Amount agorot={agorot} />
    </p>
  );
}
