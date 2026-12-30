import type { ReactNode } from "react";
import { useLoad } from "../api/useLoad";
import { useStrings } from "../i18n";
import { LoadFailure } from "./LoadFailure";

interface Props<T> {
  load: () => Promise<T>;
  children: (value: T) => ReactNode;
}

/** Loads once, then shows the result. Another `key` loads again and drops a late answer. */
export function Loader<T>({ load, children }: Props<T>) {
  const strings = useStrings();
  const { value, failure, retry } = useLoad(load);
  return (
    <>
      {/* The API calls an address that is not an id "invalid": for the user, nothing is there. */}
      <LoadFailure failure={failure === "invalid" ? "notFound" : failure} onRetry={retry} />
      {!value && !failure && <p role="status">{strings.shell.loading}</p>}
      {value && children(value)}
    </>
  );
}
