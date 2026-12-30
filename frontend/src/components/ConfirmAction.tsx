import { useState } from "react";
import { useAction } from "../api/useAction";
import { useStrings } from "../i18n";

interface Props {
  label: string;
  /** Tells apart several buttons with the same label, for screen readers. */
  about?: string;
  question: string;
  action: () => Promise<void>;
}

/** A button for what cannot be undone: it asks first, in the page itself. */
export function ConfirmAction({ label, about, question, action }: Props) {
  const { payments, errors } = useStrings();
  const [asking, setAsking] = useState(false);
  const [abandoned, setAbandoned] = useState(false);
  const { sending, failure, run } = useAction();

  function abandon() {
    if (sending) return;
    setAsking(false);
    setAbandoned(true);
  }

  return (
    <div className="confirm">
      {asking ? (
        <div role="group" aria-label={question}>
          <p>{question}</p>
          <div className="actions">
            {/* Not disabled while sending: the button would lose the keyboard focus. */}
            <button
              type="button"
              className="danger"
              aria-disabled={sending}
              onClick={() => run(action)}
            >
              {payments.confirmVoid}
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
          onClick={() => setAsking(true)}
        >
          {label}
        </button>
      )}
      <div role="alert" aria-live="assertive" className="form-error">
        {asking && failure && errors[failure]}
      </div>
    </div>
  );
}
