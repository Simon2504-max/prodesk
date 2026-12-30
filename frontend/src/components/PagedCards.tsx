import { type ReactNode, useEffect, useRef, useState } from "react";
import { type ApiErrorKind, errorKind } from "../api/errors";
import { useStrings } from "../i18n";
import { LoadFailure } from "./LoadFailure";

interface Props<Item> {
  pageSize: number;
  /** Only the first one is used. Another `key` starts a new list and drops a late answer. */
  list: (offset: number) => Promise<Item[]>;
  empty: ReactNode;
  /** The card of an item: a link, which receives the focus when more cards are loaded. */
  children: (item: Item) => ReactNode;
}

export function PagedCards<Item extends { id: string }>({
  pageSize,
  list,
  empty,
  children,
}: Props<Item>) {
  const strings = useStrings();
  const [firstList] = useState(() => list);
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
    firstList(page.offset).then(
      (loaded) => {
        if (!current) return;
        // A record added meanwhile shifts the pages, and could come back a second time.
        setItems((shown) => {
          const ids = new Set(shown.map(({ id }) => id));
          return [...shown, ...loaded.filter(({ id }) => !ids.has(id))];
        });
        setHasMore(loaded.length === pageSize);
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
  }, [firstList, pageSize, page]);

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
    load(page.offset + pageSize);
  }

  return (
    <>
      {items.length > 0 && (
        <ul className="cards" ref={cards}>
          {items.map((item) => (
            <li key={item.id}>{children(item)}</li>
          ))}
        </ul>
      )}
      <LoadFailure failure={failure} onRetry={() => load(page.offset)} />
      {loading && <p role="status">{strings.shell.loading}</p>}
      {!loading && !failure && items.length === 0 && empty}
      {!loading && !failure && hasMore && (
        <button type="button" onClick={loadMore}>
          {strings.records.loadMore}
        </button>
      )}
    </>
  );
}
