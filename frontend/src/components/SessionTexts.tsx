import type { Appointment } from "../api/appointments";
import { toLocal } from "../format/datetime";
import { useStrings } from "../i18n";

/** An old session can have neither a title nor a service. */
export function SessionTitle({ display_title }: Pick<Appointment, "display_title">) {
  const { agenda } = useStrings();
  // Typed by the user in any language: isolate its direction.
  return <bdi>{display_title ?? agenda.untitled}</bdi>;
}

export function SessionTime({ starts_at, ends_at }: Pick<Appointment, "starts_at" | "ends_at">) {
  const { agenda } = useStrings();
  const start = toLocal(starts_at);
  const end = toLocal(ends_at);
  const range = `${start.time}–${end.time}`;
  return (
    <>
      <bdi dir="ltr">{range}</bdi> {end.date !== start.date && agenda.nextDay}
    </>
  );
}
