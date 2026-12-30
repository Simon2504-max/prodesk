import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { register } from "../api/auth";
import { checkAccountName, checkEmail, checkNewPassword } from "../auth/validation";
import { AuthForm } from "../components/AuthForm";
import { FormField } from "../components/FormField";
import { useStrings } from "../i18n";
import type { LoginState } from "./LoginScreen";

export function RegisterScreen() {
  const strings = useStrings();
  const navigate = useNavigate();
  const [accountName, setAccountName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [checked, setChecked] = useState(false);
  const problems = {
    accountName: checkAccountName(accountName),
    email: checkEmail(email),
    password: checkNewPassword(password),
  };

  async function send() {
    const registeredEmail = email.trim();
    await register({ accountName: accountName.trim(), email: registeredEmail, password });
    const state: LoginState = { registeredEmail };
    await navigate("/login", { state });
  }

  return (
    <AuthForm
      title={strings.register.title}
      submitLabel={strings.register.submit}
      sendingLabel={strings.register.sending}
      messages={{ conflict: strings.register.refused }}
      validate={() => {
        setChecked(true);
        return !problems.accountName && !problems.email && !problems.password;
      }}
      send={send}
      footer={
        <>
          {strings.register.haveAccount} <Link to="/login">{strings.register.toLogin}</Link>
        </>
      }
    >
      <FormField
        label={strings.fields.accountName}
        error={checked && problems.accountName && strings.validation[problems.accountName]}
        name="account_name"
        autoComplete="organization"
        required
        value={accountName}
        onChange={(event) => setAccountName(event.target.value)}
      />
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
        hint={strings.register.passwordHint}
        error={checked && problems.password && strings.validation[problems.password]}
        type="password"
        name="password"
        autoComplete="new-password"
        dir="ltr"
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
    </AuthForm>
  );
}
