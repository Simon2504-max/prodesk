import { useStrings } from "../i18n";

export function ComingSoon({ section }: { section: "payments" }) {
  const { shell } = useStrings();
  return (
    <>
      <h1>{shell[section]}</h1>
      <p>{shell.screenComingSoon}</p>
    </>
  );
}
