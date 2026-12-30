import { useStrings } from "./i18n";

export function App() {
  const strings = useStrings();
  return <h1>{strings.appName}</h1>;
}
