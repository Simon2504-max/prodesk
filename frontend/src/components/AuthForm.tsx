import type { ReactNode } from "react";
import { useStrings } from "../i18n";
import { ValidatedForm, type ValidatedFormProps } from "./ValidatedForm";

interface Props extends ValidatedFormProps {
  title: string;
  footer: ReactNode;
}

/** Frame shared by login and register. */
export function AuthForm({ title, footer, ...form }: Props) {
  const strings = useStrings();
  return (
    <main className="auth-page">
      <p className="auth-welcome">{strings.auth.welcome}</p>
      <div className="auth">
        <p className="brand">{strings.appName}</p>
        <h1>{title}</h1>
        <ValidatedForm {...form} />
        <p>{footer}</p>
      </div>
    </main>
  );
}
