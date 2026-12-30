import type { ApiErrorKind } from "../api/errors";
import { useStrings } from "../i18n";

interface Props {
  failure: ApiErrorKind | null;
  onRetry: () => void;
}

/** Keep it on the page even without a failure, so that the message is announced. */
export function LoadFailure({ failure, onRetry }: Props) {
  const strings = useStrings();
  return (
    <>
      <div role="alert" aria-live="assertive" className="form-error">
        {failure && strings.errors[failure]}
      </div>
      {failure && failure !== "notFound" && (
        <button type="button" onClick={onRetry}>
          {strings.shell.retry}
        </button>
      )}
    </>
  );
}
