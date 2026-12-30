import { useState } from "react";
import { type Client, clients } from "../api/records";
import { FormField } from "../components/FormField";
import { RecordForm, RecordScreen } from "../components/RecordForm";
import { useStrings } from "../i18n";
import { checkName, checkNote, checkOptionalEmail, checkPhone } from "../records/validation";

export function ClientFormScreen() {
  return (
    <RecordScreen section="clients" resource={clients}>
      {(client) => <ClientForm client={client} />}
    </RecordScreen>
  );
}

/** The API stores an empty optional field as null. */
const optional = (value: string) => value.trim() || null;

function ClientForm({ client }: { client: Client | null }) {
  const strings = useStrings();
  const [name, setName] = useState(client?.name ?? "");
  const [phone, setPhone] = useState(client?.phone ?? "");
  const [email, setEmail] = useState(client?.email ?? "");
  const [note, setNote] = useState(client?.note ?? "");
  const [checked, setChecked] = useState(false);
  const problems = {
    name: checkName(name),
    phone: checkPhone(phone),
    email: checkOptionalEmail(email),
    note: checkNote(note),
  };

  return (
    <RecordForm
      section="clients"
      resource={clients}
      record={client}
      values={() => ({
        name: name.trim(),
        phone: optional(phone),
        email: optional(email),
        note: optional(note),
      })}
      validate={() => {
        setChecked(true);
        return Object.values(problems).every((problem) => problem === null);
      }}
    >
      {/* autoComplete="off": the browser would offer the professional's own details. */}
      <FormField
        label={strings.fields.name}
        error={checked && problems.name && strings.validation[problems.name]}
        name="name"
        autoComplete="off"
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <FormField
        label={strings.fields.phone}
        error={checked && problems.phone && strings.validation[problems.phone]}
        type="tel"
        name="phone"
        autoComplete="off"
        dir="ltr"
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
      />
      <FormField
        label={strings.fields.email}
        error={checked && problems.email && strings.validation[problems.email]}
        type="email"
        name="email"
        autoComplete="off"
        dir="ltr"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <FormField
        kind="multiline"
        label={strings.fields.note}
        hint={strings.clients.noteHint}
        error={checked && problems.note && strings.validation[problems.note]}
        name="note"
        autoComplete="off"
        rows={4}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
    </RecordForm>
  );
}
