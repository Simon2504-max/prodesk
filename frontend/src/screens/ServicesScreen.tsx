import { type Service, services } from "../api/records";
import { RecordList } from "../components/RecordList";
import { formatShekels } from "../format/money";

export function ServicesScreen() {
  return <RecordList section="services" list={services.list} details={price} />;
}

function price({ default_price_agorot }: Service) {
  return (
    <p>
      <bdi dir="ltr">{formatShekels(default_price_agorot)}</bdi>
    </p>
  );
}
