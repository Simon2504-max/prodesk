import { formatShekels } from "../format/money";

/** An amount in agorot, shown in shekels. Isolated, so the sign stays on its side. */
export function Money({ agorot }: { agorot: number }) {
  return (
    <bdi dir="ltr" className="money">
      {formatShekels(agorot)}
    </bdi>
  );
}

export function AmountLine({ label, agorot }: { label: string; agorot: number }) {
  const start = `${label}:`;
  return (
    <p>
      {start} <Money agorot={agorot} />
    </p>
  );
}
