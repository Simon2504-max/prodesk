import { useStrings } from "../i18n";
import { ArchivedIcon } from "./icons";

/** A status is always an icon and a text, never a color alone. */
export function ArchivedChip() {
  const { records } = useStrings();
  return (
    <span className="chip chip-archived">
      <ArchivedIcon />
      {records.archived}
    </span>
  );
}
