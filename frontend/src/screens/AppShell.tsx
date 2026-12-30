import { useEffect, useState } from "react";
import { Link, NavLink, Outlet } from "react-router";
import { getMe, type Me } from "../api/auth";
import { type ApiErrorKind, errorKind } from "../api/errors";
import { clearSession } from "../auth/session";
import { useStrings } from "../i18n";

export function AppShell() {
  const strings = useStrings();
  const [me, setMe] = useState<Me | null>(null);
  const [failure, setFailure] = useState<ApiErrorKind | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    getMe().then(
      (value) => {
        if (current) setMe(value);
      },
      (error: unknown) => {
        // On "unauthorized" the session has ended and the route guard shows login.
        if (current) setFailure(errorKind(error));
      },
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  function retry() {
    setFailure(null);
    setAttempt(attempt + 1);
  }

  const sections = [
    { to: "/clients", label: strings.shell.clients, ready: true },
    { to: "/agenda", label: strings.shell.agenda, ready: false },
    { to: "/payments", label: strings.shell.payments, ready: false },
  ];

  return (
    <div className="shell">
      <header>
        <Link to="/" className="brand">
          {strings.appName}
        </Link>
        {/* The name can be in any language: isolate its direction from the page. */}
        <bdi className="account">{me?.account.name}</bdi>
        <button type="button" onClick={clearSession}>
          {strings.shell.logout}
        </button>
      </header>
      <nav aria-label={strings.shell.navigation}>
        {sections.map(({ to, label, ready }) => (
          <NavLink key={to} to={to}>
            {label} {!ready && <span className="badge">{strings.shell.comingSoon}</span>}
          </NavLink>
        ))}
      </nav>
      <main>
        <div role="alert" aria-live="assertive" className="form-error">
          {failure && strings.errors[failure]}
        </div>
        {failure && (
          <button type="button" onClick={retry}>
            {strings.shell.retry}
          </button>
        )}
        {!me && !failure && <p role="status">{strings.shell.loading}</p>}
        {me && <Outlet />}
      </main>
    </div>
  );
}
