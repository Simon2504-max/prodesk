import type { Charge } from "../api/charges";
import { useStrings } from "../i18n";

/** Its session is gone, but the API never voids a charge that has payments. */
export function ReviewNote({ charge }: { charge: Charge }) {
  const { payments } = useStrings();
  const { appointment_deleted: deleted, source, status } = charge;
  if (!deleted || source !== "auto" || status !== "active") return null;
  return <p className="hint">{payments.sessionDeleted}</p>;
}
