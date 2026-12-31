import type { ReactNode } from "react";

/** Decorative: the text or the button around the icon carries the meaning. CSS sets the size. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function HomeIcon() {
  return (
    <Icon>
      <path d="M3 11.5 12 4l9 7.5" />
      <path d="M5.5 9.5V20h13V9.5M10 20v-5.5h4V20" />
    </Icon>
  );
}

/** An open eye. */
export function ShowIcon() {
  return (
    <Icon>
      <path d="M2 12c2.2-4.3 5.7-6.5 10-6.5s7.8 2.2 10 6.5c-2.2 4.3-5.7 6.5-10 6.5S4.2 16.3 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </Icon>
  );
}

/** The same eye, crossed out. */
export function HideIcon() {
  return (
    <Icon>
      <path d="M2 12c2.2-4.3 5.7-6.5 10-6.5s7.8 2.2 10 6.5c-2.2 4.3-5.7 6.5-10 6.5S4.2 16.3 2 12z" />
      <circle cx="12" cy="12" r="3" />
      <path d="M4 20 20 4" />
    </Icon>
  );
}

export function ClientsIcon() {
  return (
    <Icon>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
      <path d="M15.5 4.9a3.3 3.3 0 0 1 0 6.2" />
      <path d="M18 14.6c2.1.8 3.5 2.7 3.5 5.4" />
    </Icon>
  );
}

export function AgendaIcon() {
  return (
    <Icon>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 10h17M8 2.8v4M16 2.8v4" />
      <path d="M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" />
    </Icon>
  );
}

/** A coin with the shekel sign, drawn as lines so it needs no font. */
export function PaymentsIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9.2" />
      <path d="M8 16V8h3.2a2.3 2.3 0 0 1 2.3 2.3V13" />
      <path d="M16 8v8h-3.2a2.3 2.3 0 0 1-2.3-2.3V11" />
    </Icon>
  );
}

export function ArchivedIcon() {
  return (
    <Icon>
      <rect x="3" y="4" width="18" height="5" rx="1.5" />
      <path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" />
    </Icon>
  );
}

export function AddIcon() {
  return (
    <Icon>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function ExpectedIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Icon>
  );
}

export function PresentIcon() {
  return (
    <Icon>
      <path d="M4.5 12.5l5 5 10-11" />
    </Icon>
  );
}

export function AbsentIcon() {
  return (
    <Icon>
      <path d="M6 6l12 12M18 6 6 18" />
    </Icon>
  );
}

/** A half-filled circle. */
export function PartialIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
    </Icon>
  );
}

export function UnpaidIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h8" />
    </Icon>
  );
}

export function LateIcon() {
  return (
    <Icon>
      <path d="M12 3.5 22 20.5H2z" />
      <path d="M12 10v4.5M12 17.5h.01" />
    </Icon>
  );
}

export function CancelledIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.8 5.8l12.4 12.4" />
    </Icon>
  );
}
