import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { he } from "../i18n/he";
import { openApp, sent } from "../test/app";
import { fakeApi, json } from "../test/fakes";

const PASSWORD = "demo-password-123";

const field = (label: string) => screen.getByLabelText(label);
const password = () => field(he.fields.password);
const button = (name: string) => screen.getByRole("button", { name });

describe.each([
  {
    path: "/login",
    submit: he.login.submit,
    call: "POST /auth/login",
    autoComplete: "current-password",
    description: he.validation.passwordRequired,
  },
  {
    path: "/register",
    submit: he.register.submit,
    call: "POST /auth/register",
    autoComplete: "new-password",
    description: `${he.register.passwordHint} ${he.validation.passwordTooShort}`,
  },
])("the password on $path", ({ path, submit, call, autoComplete, description }) => {
  it("is hidden, then shown and hidden on request, without sending the form", async () => {
    const fake = fakeApi({});
    const user = openApp(path);
    await user.type(password(), PASSWORD);
    expect(password()).toHaveAttribute("type", "password");

    await user.click(button(he.auth.showPassword));

    expect(password()).toHaveAttribute("type", "text");
    expect(password()).toHaveValue(PASSWORD);
    expect(password()).toHaveAttribute("autocomplete", autoComplete);
    expect(password()).toHaveAttribute("spellcheck", "false");
    expect(screen.queryByRole("button", { name: he.auth.showPassword })).not.toBeInTheDocument();

    await user.click(button(he.auth.hidePassword));

    expect(password()).toHaveAttribute("type", "password");
    expect(password()).toHaveValue(PASSWORD);
    expect(button(he.auth.showPassword)).toBeVisible();
    expect(password()).not.toHaveAttribute("aria-invalid");
    expect(fake).not.toHaveBeenCalled();
  });

  it("is shown and hidden with the keyboard", async () => {
    const user = openApp(path);
    await user.click(password());

    await user.tab();
    expect(button(he.auth.showPassword)).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(password()).toHaveAttribute("type", "text");
    expect(button(he.auth.hidePassword)).toHaveFocus();
    await user.keyboard(" ");
    expect(password()).toHaveAttribute("type", "password");
  });

  it("keeps its hint and error when shown", async () => {
    const user = openApp(path);
    await user.click(button(submit));

    await user.click(button(he.auth.showPassword));

    expect(password()).toHaveAttribute("aria-invalid", "true");
    expect(password()).toHaveAccessibleDescription(description);
  });

  it("stays visible after a failed submission with Enter", async () => {
    const fake = fakeApi({ [call]: () => json(500, {}) });
    const user = openApp(path);
    if (path === "/register") await user.type(field(he.fields.accountName), "Demo Studio");
    await user.type(field(he.fields.email), "demo@example.com");
    await user.click(button(he.auth.showPassword));

    await user.type(password(), `${PASSWORD}{Enter}`);

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(he.errors.server));
    expect(sent(fake, "POST")).toHaveLength(1);
    expect(password()).toHaveAttribute("type", "text");
    expect(password()).toHaveValue(PASSWORD);
  });
});
