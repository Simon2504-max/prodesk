import { useState } from "react";
import { Link, useLocation } from "react-router";
import { login } from "../api/auth";
import { startSession } from "../auth/session";
import { checkEmail, checkPassword } from "../auth/validation";
import { AuthForm } from "../components/AuthForm";
import { FormField } from "../components/FormField";
import { useStrings } from "../i18n";

/** Passed by the register screen in the navigation state, never in the URL. */
export interface LoginState {
  registeredEmail?: string;
}

export function LoginScreen() {
  const strings = useStrings();
  const state = useLocation().state as LoginState | null;
  const [email, setEmail] = useState(state?.registeredEmail ?? "");
  const [password, setPassword] = useState("");
  const [checked, setChecked] = useState(false);
  const problems = { email: checkEmail(email), password: checkPassword(password) };

  return (
    <AuthForm
      title={strings.login.title}
      submitLabel={strings.login.submit}
      sendingLabel={strings.login.sending}
      notice={state?.registeredEmail ? strings.login.registered : undefined}
      messages={{ unauthorized: strings.login.wrongCredentials }}
      validate={() => {
        setChecked(true);
        return !problems.email && !problems.password;
      }}
      // The route guard opens the application as soon as the session starts.
      send={async () => startSession(await login(email.trim(), password))}
      footer={
        <>
          {strings.login.noAccount} <Link to="/register">{strings.login.toRegister}</Link>
        </>
      }
    >
      <FormField
        label={strings.fields.email}
        error={checked && problems.email && strings.validation[problems.email]}
        type="email"
        name="email"
        autoComplete="username"
        dir="ltr"
        required
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <FormField
        label={strings.fields.password}
        error={checked && problems.password && strings.validation[problems.password]}
        type="password"
        name="password"
        autoComplete="current-password"
        dir="ltr"
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
    </AuthForm>
  );
}
