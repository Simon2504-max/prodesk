import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { expect, it } from "vitest";
import { he } from "../i18n/he";
import { HomeScreen } from "./HomeScreen";

const SECTIONS = ["clients", "agenda", "payments"] as const;

function Address() {
  return <output data-testid="address">{useLocation().pathname}</output>;
}

function open() {
  render(
    <MemoryRouter>
      <HomeScreen />
      <Address />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const tile = (section: (typeof SECTIONS)[number]) =>
  screen.getByRole("link", { name: `${he.shell[section]} ${he.home[section]}` });

it("reaches every tile with the keyboard, in order", async () => {
  const user = open();
  expect(screen.getAllByRole("link")).toHaveLength(3);

  for (const section of SECTIONS) {
    await user.tab();
    expect(tile(section)).toHaveFocus();
  }
});

it.each(SECTIONS)("opens %s with the Enter key", async (section) => {
  const user = open();

  tile(section).focus();
  await user.keyboard("{Enter}");

  expect(screen.getByTestId("address")).toHaveTextContent(`/${section}`);
});

it("hides the icons from screen readers", () => {
  open();

  const icons = document.querySelectorAll("svg");
  expect(icons).toHaveLength(3);
  for (const icon of icons) expect(icon).toHaveAttribute("aria-hidden", "true");
});
