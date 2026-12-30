import { type ReactNode, type SubmitEvent, useState } from "react";
import { type ApiErrorKind, errorKind } from "../api/errors";
import { useStrings } from "../i18n";

interface Props {
  title: string;
  submitLabel: string;
  sendingLabel: string;
  notice?: string;
  /** Messages that replace the general ones on this form. */
  messages: Partial<Record<ApiErrorKind, string>>;
  /** Shows the field errors and returns whether the form can be sent. */
  validate: () => boolean;
  send: () => Promise<void>;
  children: ReactNode;
  footer: ReactNode;
}

/** Frame shared by login and register: sending state, errors and focus. */
export function AuthForm(props: Props) {
  const strings = useStrings();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ApiErrorKind | null>(null);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setFailure(null);
    if (!props.validate()) {
      // After the errors are displayed, so a screen reader announces them with the field.
      setTimeout(() => form.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
      return;
    }
    setSending(true);
    try {
      await props.send();
    } catch (error) {
      setFailure(errorKind(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="auth">
      <p className="brand">{strings.appName}</p>
      <h1>{props.title}</h1>
      {props.notice && !failure && (
        <p role="status" className="notice">
          {props.notice}
        </p>
      )}
      <form onSubmit={submit} noValidate>
        {props.children}
        {/* Always present: screen readers announce changes inside an existing region. */}
        <div role="alert" aria-live="assertive" className="form-error">
          {failure && (props.messages[failure] ?? strings.errors[failure])}
        </div>
        <button type="submit" className="primary" disabled={sending}>
          {sending ? props.sendingLabel : props.submitLabel}
        </button>
      </form>
      <p>{props.footer}</p>
    </main>
  );
}
