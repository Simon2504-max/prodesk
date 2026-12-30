import { useEffect, useState } from "react";
import { type ApiErrorKind, errorKind } from "./errors";

/**
 * Load something once, when the component appears. To load something else, give the
 * component another `key`: it starts again from an empty state.
 */
export function useLoad<T>(load: () => Promise<T>) {
  const [firstLoad] = useState(() => load);
  const [value, setValue] = useState<T | null>(null);
  const [failure, setFailure] = useState<ApiErrorKind | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    firstLoad().then(
      (loaded) => {
        if (current) setValue(loaded);
      },
      (error: unknown) => {
        // On "unauthorized" the session has ended and the route guard shows login.
        if (current) setFailure(errorKind(error));
      },
    );
    return () => {
      current = false;
    };
  }, [firstLoad, attempt]);

  function retry() {
    setFailure(null);
    setAttempt(attempt + 1);
  }

  return { value, failure, retry };
}
