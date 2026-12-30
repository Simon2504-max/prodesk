import { he } from "./he";

/** Every language provides exactly these texts. */
export type Dictionary = typeof he;

/**
 * The texts of the current language. Components only use this hook, so a language choice
 * can be added here without changing them.
 */
export function useStrings(): Dictionary {
  return he;
}
