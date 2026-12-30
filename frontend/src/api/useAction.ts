import { useState } from "react";
import { type ApiErrorKind, errorKind } from "./errors";

/** One call at a time, started by a button: `run` does nothing while another is sending. */
export function useAction() {
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ApiErrorKind | null>(null);

  async function run(action: () => Promise<void>) {
    if (sending) return;
    setFailure(null);
    setSending(true);
    try {
      await action();
    } catch (error) {
      setFailure(errorKind(error));
    } finally {
      setSending(false);
    }
  }

  return { sending, failure, run };
}
