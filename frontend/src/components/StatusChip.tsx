import type { Attendance } from "../api/appointments";
import { useStrings } from "../i18n";
import { AbsentIcon, ArchivedIcon, CancelledIcon, ExpectedIcon, PresentIcon } from "./icons";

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

export function CancelledChip() {
  const { agenda } = useStrings();
  return (
    <span className="chip chip-archived">
      <CancelledIcon />
      {agenda.cancelled}
    </span>
  );
}

const ATTENDANCE_ICONS = { expected: ExpectedIcon, present: PresentIcon, absent: AbsentIcon };

export function AttendanceChip({ attendance }: { attendance: Attendance }) {
  const strings = useStrings();
  const Icon = ATTENDANCE_ICONS[attendance];
  return (
    <span className={`chip chip-${attendance}`}>
      <Icon />
      {strings.attendance[attendance]}
    </span>
  );
}
