import { useState } from "react";
import { type Service, services } from "../api/records";
import { FormField } from "../components/FormField";
import { RecordForm, RecordScreen } from "../components/RecordForm";
import { parseShekels, plainShekels } from "../format/money";
import { useStrings } from "../i18n";
import { checkName, checkPrice } from "../records/validation";

export function ServiceFormScreen() {
  return (
    <RecordScreen section="services" resource={services}>
      {(service) => <ServiceForm service={service} />}
    </RecordScreen>
  );
}

function ServiceForm({ service }: { service: Service | null }) {
  const strings = useStrings();
  const [name, setName] = useState(service?.name ?? "");
  const [price, setPrice] = useState(service ? plainShekels(service.default_price_agorot) : "");
  const [checked, setChecked] = useState(false);
  const problems = { name: checkName(name), price: checkPrice(price) };

  function values() {
    const default_price_agorot = parseShekels(price);
    if (default_price_agorot === null) throw new Error("The price was not validated");
    return { name: name.trim(), default_price_agorot };
  }

  return (
    <RecordForm
      section="services"
      resource={services}
      record={service}
      values={values}
      validate={() => {
        setChecked(true);
        return !problems.name && !problems.price;
      }}
    >
      <FormField
        label={strings.fields.name}
        error={checked && problems.name && strings.validation[problems.name]}
        name="name"
        autoComplete="off"
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {/* Text, not type="number": the browser would turn the amount into a decimal number. */}
      <FormField
        label={strings.fields.defaultPrice}
        hint={strings.services.priceHint}
        error={checked && problems.price && strings.validation[problems.price]}
        inputMode="decimal"
        name="default_price"
        autoComplete="off"
        dir="ltr"
        required
        value={price}
        onChange={(event) => setPrice(event.target.value)}
      />
    </RecordForm>
  );
}
