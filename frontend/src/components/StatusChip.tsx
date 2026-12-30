import type { Attendance } from "../api/appointments";
import { useStrings } from "../i18n";
import {
  AbsentIcon,
  ArchivedIcon,
  CancelledIcon,
  ExpectedIcon,
  LateIcon,
  PartialIcon,
  PresentIcon,
  UnpaidIcon,
} from "./icons";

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

const PAYMENT_CHIPS = {
  allPaid: { color: "paid", Icon: PresentIcon },
  paid: { color: "paid", Icon: PresentIcon },
  partial: { color: "partial", Icon: PartialIcon },
  unpaid: { color: "unpaid", Icon: UnpaidIcon },
  late: { color: "late", Icon: LateIcon },
  void: { color: "void", Icon: CancelledIcon },
};

export type PaymentChipStatus = keyof typeof PAYMENT_CHIPS;

export function PaymentChip({ status }: { status: PaymentChipStatus }) {
  const strings = useStrings();
  const { color, Icon } = PAYMENT_CHIPS[status];
  return (
    <span className={`chip chip-${color}`}>
      <Icon />
      {strings.paymentStatus[status]}
    </span>
  );
}
