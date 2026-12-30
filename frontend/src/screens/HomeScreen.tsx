import { Link } from "react-router";
import { AgendaIcon, ClientsIcon, PaymentsIcon } from "../components/icons";
import { useStrings } from "../i18n";

const TILES = [
  { section: "clients", Icon: ClientsIcon },
  { section: "agenda", Icon: AgendaIcon },
  { section: "payments", Icon: PaymentsIcon },
] as const;

export function HomeScreen() {
  const { shell, home } = useStrings();
  return (
    <>
      <h1>{shell.welcome}</h1>
      <ul className="tiles">
        {TILES.map(({ section, Icon }) => (
          <li key={section}>
            <Link to={`/${section}`} className={`tile tile-${section}`}>
              <Icon />
              <p className="tile-title">{shell[section]}</p>
              <p>{home[section]}</p>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
