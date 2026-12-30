import { type ReactNode, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { type ApiErrorKind, errorKind } from "../api/errors";
import type { RecordBase, Resource } from "../api/records";
import { useLoad } from "../api/useLoad";
import { useStrings } from "../i18n";
import { LoadFailure } from "./LoadFailure";
import type { ListState } from "./RecordList";
import { ArchivedChip } from "./StatusChip";
import { ValidatedForm } from "./ValidatedForm";

type Section = "clients" | "services";

interface ScreenProps<Values, Item extends RecordBase & Values> {
  section: Section;
  resource: Resource<Values, Item>;
  /** The form, empty when there is no record yet. */
  children: (record: Item | null) => ReactNode;
}

/** Opens the form of a new record, or of the record whose id is in the address. */
export function RecordScreen<Values, Item extends RecordBase & Values>(
  props: ScreenProps<Values, Item>,
) {
  const strings = useStrings();
  const { id } = useParams();
  return (
    <div className="record">
      <Link to={`/${props.section}`} className="back">
        {strings.records.back}
      </Link>
      {id === undefined ? props.children(null) : <Loaded key={id} id={id} {...props} />}
    </div>
  );
}

function Loaded<Values, Item extends RecordBase & Values>({
  id,
  resource,
  children,
}: ScreenProps<Values, Item> & { id: string }) {
  const strings = useStrings();
  const { value, failure, retry } = useLoad(() => resource.get(id));
  return (
    <>
      {/* The API calls an address that is not an id "invalid": for the user, nothing is there. */}
      <LoadFailure failure={failure === "invalid" ? "notFound" : failure} onRetry={retry} />
      {!value && !failure && <p role="status">{strings.shell.loading}</p>}
      {value && children(value)}
    </>
  );
}

interface FormProps<Values, Item extends RecordBase & Values> {
  section: Section;
  resource: Resource<Values, Item>;
  record: Item | null;
  /** The current content of the fields. Only read once `validate` has accepted it. */
  values: () => Values;
  validate: () => boolean;
  children: ReactNode;
}

export function RecordForm<Values extends object, Item extends RecordBase & Values>({
  section,
  resource,
  record,
  values,
  validate,
  children,
}: FormProps<Values, Item>) {
  const strings = useStrings();
  const navigate = useNavigate();

  async function send() {
    const current = values();
    if (record) {
      const changes = changedFields(record, current);
      if (Object.keys(changes).length > 0) await resource.update(record.id, changes);
    } else {
      await resource.create(current);
    }
    const state: ListState = { saved: true };
    await navigate(`/${section}`, { state });
  }

  return (
    <>
      <h1>{record ? strings[section].edit : strings[section].add}</h1>
      <ValidatedForm
        submitLabel={strings.records.save}
        sendingLabel={strings.records.saving}
        validate={validate}
        send={send}
      >
        {children}
      </ValidatedForm>
      {record && <ArchiveSection resource={resource} record={record} />}
    </>
  );
}

function changedFields<Values extends object>(before: Values, after: Values): Partial<Values> {
  const changes: Partial<Values> = {};
  for (const field of Object.keys(after) as (keyof Values)[]) {
    if (after[field] !== before[field]) changes[field] = after[field];
  }
  return changes;
}

/** Stays on the screen after a click, so what is typed in the form is not lost. */
function ArchiveSection<Values, Item extends RecordBase & Values>({
  resource,
  record,
}: {
  resource: Resource<Values, Item>;
  record: Item;
}) {
  const { records, errors } = useStrings();
  const [archived, setArchived] = useState(record.archived_at !== null);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ApiErrorKind | null>(null);

  async function toggle() {
    setFailure(null);
    setSending(true);
    try {
      const updated = await resource.setArchived(record.id, !archived);
      setArchived(updated.archived_at !== null);
    } catch (error) {
      setFailure(errorKind(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="archive">
      <div role="status">{archived && <ArchivedChip />}</div>
      <p className="hint">{records.archiveHint}</p>
      <div role="alert" aria-live="assertive" className="form-error">
        {failure && errors[failure]}
      </div>
      {/* Not disabled while sending: the button would lose the keyboard focus. */}
      <button type="button" aria-disabled={sending} onClick={sending ? undefined : toggle}>
        {archived ? records.unarchive : records.archive}
      </button>
    </section>
  );
}
