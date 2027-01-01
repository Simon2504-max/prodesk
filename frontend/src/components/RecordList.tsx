import type { ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { type ListOptions, PAGE_SIZE, type RecordBase } from "../api/records";
import { useStrings } from "../i18n";
import { AddIcon } from "./icons";
import { PagedCards } from "./PagedCards";
import { ArchivedChip } from "./StatusChip";

/** Passed by the forms in the navigation state. */
export interface ListState {
  saved?: boolean;
  deleted?: boolean;
}

interface Props<Item> {
  section: "clients" | "services";
  list: (options: ListOptions) => Promise<Item[]>;
  /** What a card shows under the name. */
  details: (item: Item) => ReactNode;
}

export function RecordList<Item extends RecordBase>({ section, list, details }: Props<Item>) {
  const strings = useStrings();
  const [params, setParams] = useSearchParams();
  const state = useLocation().state as ListState | null;
  const includeArchived = params.get("archived") === "1";

  return (
    <>
      <div className="list-header">
        <h1>{strings.shell[section]}</h1>
        <Link to={`/${section}/new`} className="button primary">
          <AddIcon />
          {strings[section].add}
        </Link>
      </div>
      {state?.saved && (
        <p role="status" className="notice">
          {strings.records.saved}
        </p>
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={includeArchived}
          onChange={(event) =>
            setParams(event.target.checked ? { archived: "1" } : {}, { replace: true })
          }
        />
        {strings.records.showArchived}
      </label>
      {/* The key starts a new list, so a late answer to the other filter is ignored. */}
      <PagedCards
        key={String(includeArchived)}
        pageSize={PAGE_SIZE}
        list={(offset) => list({ includeArchived, offset })}
        empty={<p className="empty">{strings[section].empty}</p>}
      >
        {(item) => (
          <Link to={`/${section}/${item.id}`} className={`card card-${section}`}>
            {/* Typed by the user in any language: isolate its direction. */}
            <p className="card-title">
              <bdi>{item.name}</bdi>
            </p>
            {details(item)}
            {item.archived_at && <ArchivedChip />}
          </Link>
        )}
      </PagedCards>
    </>
  );
}
