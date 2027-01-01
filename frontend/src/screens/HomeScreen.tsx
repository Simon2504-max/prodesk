import type { ReactNode } from "react";
import { Link } from "react-router";
import { listAppointments } from "../api/appointments";
import { listBalances } from "../api/charges";
import { clients, listActive } from "../api/records";
import { useLoad } from "../api/useLoad";
import { AgendaIcon, ClientsIcon, PaymentsIcon } from "../components/icons";
import { Money } from "../components/Money";
import { dayPeriod, toLocal, today } from "../format/datetime";
import { sumAgorot } from "../format/money";
import { useStrings } from "../i18n";

async function countActiveClients(): Promise<number> {
  return (await listActive(clients)).length;
}

async function countSessionsToday(): Promise<number> {
  const date = today();
  const sessions = await listAppointments(dayPeriod(date));
  // The API also returns a session of the day before that ends today. Like in the agenda, a
  // session belongs to the day it starts.
  return sessions.filter(({ starts_at }) => toLocal(starts_at).date === date).length;
}

async function sumDueNow(): Promise<number> {
  return sumAgorot((await listBalances(true)).map((balance) => balance.due_now_agorot));
}

export function HomeScreen() {
  const { shell, home, payments } = useStrings();
  return (
    <>
      <h1>{shell.welcome}</h1>
      <ul className="tiles">
        <Tile section="clients" icon={<ClientsIcon />}>
          <Info label={home.activeClients} load={countActiveClients} />
        </Tile>
        <Tile section="agenda" icon={<AgendaIcon />}>
          <Info label={home.sessionsToday} load={countSessionsToday} />
        </Tile>
        <Tile section="payments" icon={<PaymentsIcon />}>
          <Info
            label={payments.dueNow}
            load={sumDueNow}
            show={(agorot) => <Money agorot={agorot} />}
          />
        </Tile>
      </ul>
    </>
  );
}

interface TileProps {
  section: "clients" | "agenda" | "payments";
  icon: ReactNode;
  children: ReactNode;
}

function Tile({ section, icon, children }: TileProps) {
  const { shell, home } = useStrings();
  return (
    <li>
      <Link to={`/${section}`} className={`tile tile-${section}`}>
        {icon}
        <p className="tile-title">{shell[section]}</p>
        <p>{home[section]}</p>
        {children}
      </Link>
    </li>
  );
}

interface InfoProps {
  label: string;
  load: () => Promise<number>;
  show?: (value: number) => ReactNode;
}

/** An extra: while it loads, or when it cannot be loaded, the tile simply works without it. */
function Info({ label, load, show = String }: InfoProps) {
  const { value } = useLoad(load);
  if (value === null) return null;
  const start = `${label}:`;
  return (
    <p>
      {start} {show(value)}
    </p>
  );
}
