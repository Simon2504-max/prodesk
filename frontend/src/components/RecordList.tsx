import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { type ApiErrorKind, errorKind } from "../api/errors";
import { type ListOptions, PAGE_SIZE, type RecordBase } from "../api/records";
import { useStrings } from "../i18n";
import { AddIcon } from "./icons";
import { LoadFailure } from "./LoadFailure";
import { ArchivedChip } from "./StatusChip";

/** Passed by the forms in the navigation state. */
export interface ListState {
  saved?: boolean;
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
      <Cards
        key={String(includeArchived)}
        section={section}
        list={list}
        details={details}
        includeArchived={includeArchived}
      />
    </>
  );
}

function Cards<Item extends RecordBase>({
  section,
  list,
  details,
  includeArchived,
}: Props<Item> & { includeArchived: boolean }) {
  const strings = useStrings();
  const [items, setItems] = useState<Item[]>([]);
  // A new object asks again, even for the same page: that is how a retry works.
  const [page, setPage] = useState({ offset: 0 });
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<ApiErrorKind | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const cards = useRef<HTMLUListElement>(null);
  const firstNewCard = useRef<number | null>(null);

  useEffect(() => {
    let current = true;
    list({ includeArchived, offset: page.offset }).then(
      (loaded) => {
        if (!current) return;
        // A record added meanwhile shifts the pages, and could come back a second time.
        setItems((shown) => {
          const ids = new Set(shown.map(({ id }) => id));
          return [...shown, ...loaded.filter(({ id }) => !ids.has(id))];
        });
        setHasMore(loaded.length === PAGE_SIZE);
        setLoading(false);
      },
      (error: unknown) => {
        if (!current) return;
        setFailure(errorKind(error));
        setLoading(false);
      },
    );
    return () => {
      current = false;
    };
  }, [list, includeArchived, page]);

  // The "load more" button may be gone: keyboard users continue from the first new card.
  useEffect(() => {
    if (firstNewCard.current === null || items.length <= firstNewCard.current) return;
    cards.current?.querySelectorAll("a")[firstNewCard.current]?.focus();
    firstNewCard.current = null;
  }, [items]);

  function load(offset: number) {
    setFailure(null);
    setLoading(true);
    setPage({ offset });
  }

  function loadMore() {
    firstNewCard.current = items.length;
    load(page.offset + PAGE_SIZE);
  }

  return (
    <>
      {items.length > 0 && (
        <ul className="cards" ref={cards}>
          {items.map((item) => (
            <li key={item.id}>
              <Link to={`/${section}/${item.id}`} className="card">
                {/* Typed by the user in any language: isolate its direction. */}
                <p className="card-title">
                  <bdi>{item.name}</bdi>
                </p>
                {details(item)}
                {item.archived_at && <ArchivedChip />}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadFailure failure={failure} onRetry={() => load(page.offset)} />
      {loading && <p role="status">{strings.shell.loading}</p>}
      {!loading && !failure && items.length === 0 && (
        <p className="empty">{strings[section].empty}</p>
      )}
      {!loading && !failure && hasMore && (
        <button type="button" onClick={loadMore}>
          {strings.records.loadMore}
        </button>
      )}
    </>
  );
}
