import { Link, NavLink, Outlet } from "react-router";
import { getMe } from "../api/auth";
import { useLoad } from "../api/useLoad";
import { clearSession } from "../auth/session";
import { HomeIcon } from "../components/icons";
import { LoadFailure } from "../components/LoadFailure";
import { useStrings } from "../i18n";

export function AppShell() {
  const strings = useStrings();
  const { value: me, failure, retry } = useLoad(getMe);

  const sections = [
    { to: "/clients", label: strings.shell.clients, ready: true },
    { to: "/services", label: strings.shell.services, ready: true },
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
        {/* Without "end", every address would count as inside "/". */}
        <NavLink to="/" end>
          <HomeIcon />
          {strings.shell.home}
        </NavLink>
        {sections.map(({ to, label, ready }) => (
          <NavLink key={to} to={to}>
            {label} {!ready && <span className="badge">{strings.shell.comingSoon}</span>}
          </NavLink>
        ))}
      </nav>
      <main>
        <LoadFailure failure={failure} onRetry={retry} />
        {!me && !failure && <p role="status">{strings.shell.loading}</p>}
        {me && <Outlet />}
      </main>
    </div>
  );
}
