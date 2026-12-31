import { type InputHTMLAttributes, useState } from "react";
import { useStrings } from "../i18n";
import { HideIcon, ShowIcon } from "./icons";

export type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "dir">;

/** A password, hidden until the user asks to see it. */
export function PasswordInput(props: PasswordInputProps) {
  const strings = useStrings();
  const [visible, setVisible] = useState(false);

  return (
    // Left to right, like the password: the button sits where the text ends.
    <div className="password" dir="ltr">
      {/* A visible password is plain text: the browser must not check or change it. */}
      <input
        {...props}
        type={visible ? "text" : "password"}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
      />
      <button
        type="button"
        aria-label={visible ? strings.auth.hidePassword : strings.auth.showPassword}
        onClick={() => setVisible(!visible)}
      >
        {visible ? <HideIcon /> : <ShowIcon />}
      </button>
    </div>
  );
}
