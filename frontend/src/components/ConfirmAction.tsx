import { type ReactNode, useId, useState } from "react";
import { useAction } from "../api/useAction";
import { useStrings } from "../i18n";

interface Props {
  label: string;
  /** Tells apart several buttons with the same label, for screen readers. */
  about?: string;
  question: ReactNode;
  /** The answer that does it. "Yes, cancel" by default. */
  confirmLabel?: string;
  /** Loads what the question needs. When it fails, nothing is asked. */
  prepare?: () => Promise<void>;
  action: () => Promise<void>;
}

/** A button for what cannot be undone: it asks first, in the page itself. */
export function ConfirmAction(props: Props) {
  const { label, about, question, confirmLabel, prepare, action } = props;
  const { payments, errors } = useStrings();
  const questionId = useId();
  const [asking, setAsking] = useState(false);
  const [abandoned, setAbandoned] = useState(false);
  const preparation = useAction();
  const { sending, failure, run } = useAction();
  const shownFailure = asking ? failure : preparation.failure;

  function ask() {
    return preparation.run(async () => {
      await prepare?.();
      setAsking(true);
    });
  }

  function abandon() {
    if (sending) return;
    setAsking(false);
    setAbandoned(true);
  }

  return (
    <div className="confirm">
      {asking ? (
        <div role="group" aria-labelledby={questionId}>
          <p id={questionId}>{question}</p>
          <div className="actions">
            {/* Not disabled while sending: the button would lose the keyboard focus. */}
            <button
              type="button"
              className="danger"
              aria-disabled={sending}
              onClick={() => run(action)}
            >
              {confirmLabel ?? payments.confirmVoid}
            </button>
            {/* The harmless answer gets the focus: a second Enter changes nothing. */}
            <button type="button" autoFocus aria-disabled={sending} onClick={abandon}>
              {payments.keep}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          autoFocus={abandoned}
          aria-label={about && `${label}: ${about}`}
          aria-disabled={preparation.sending}
          onClick={ask}
        >
          {label}
        </button>
      )}
      <div role="alert" aria-live="assertive" className="form-error">
        {shownFailure && errors[shownFailure]}
      </div>
    </div>
  );
}
