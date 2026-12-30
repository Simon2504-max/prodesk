import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

const HEBREW = "/[\\u0590-\\u05FF]/";
const VISIBLE_ATTRIBUTES = "/^(alt|aria-label|aria-description|placeholder|title)$/";
const DICTIONARY = "Visible text belongs in the dictionary (src/i18n).";

const restricted = [
  { selector: "JSXText[value=/\\S/]", message: DICTIONARY },
  { selector: "JSXElement > JSXExpressionContainer > Literal", message: DICTIONARY },
  { selector: "JSXElement > JSXExpressionContainer > TemplateLiteral", message: DICTIONARY },
  {
    selector: `JSXAttribute[name.name=${VISIBLE_ATTRIBUTES}] Literal`,
    message: DICTIONARY,
  },
  { selector: "JSXAttribute[name.name='style']", message: "Use a class in styles.css." },
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: "Never inject HTML.",
  },
];
const hebrew = [
  { selector: `Literal[value=${HEBREW}]`, message: DICTIONARY },
  { selector: `TemplateElement[value.raw=${HEBREW}]`, message: DICTIONARY },
];

export default defineConfig([
  globalIgnores(["dist", "node_modules"]),
  js.configs.recommended,
  tseslint.configs.strict,
  reactHooks.configs.flat.recommended,
  {
    rules: {
      "no-console": "error",
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-syntax": ["error", ...restricted, ...hebrew],
    },
  },
  {
    files: ["src/i18n/**", "**/*.test.{ts,tsx}"],
    rules: { "no-restricted-syntax": ["error", ...restricted] },
  },
]);
