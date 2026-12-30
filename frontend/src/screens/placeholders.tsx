import { useStrings } from "../i18n";

export function Home() {
  const { shell } = useStrings();
  return (
    <>
      <h1>{shell.welcome}</h1>
      <p>{shell.empty}</p>
    </>
  );
}

export function ComingSoon({ section }: { section: "clients" | "agenda" | "payments" }) {
  const { shell } = useStrings();
  return (
    <>
      <h1>{shell[section]}</h1>
      <p>{shell.screenComingSoon}</p>
    </>
  );
}
