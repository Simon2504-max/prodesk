import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ApiError } from "../api/errors";
import { he } from "../i18n/he";
import { ConfirmAction } from "./ConfirmAction";

const button = (name: string) => screen.getByRole("button", { name });

function open(action: () => Promise<void>) {
  render(<ConfirmAction label="Void" about="75" question="Sure?" action={action} />);
  return userEvent.setup();
}

it("asks first, and does nothing when the answer is no", async () => {
  const action = vi.fn(async () => undefined);
  const user = open(action);

  await user.click(button("Void: 75"));
  expect(screen.getByRole("group", { name: "Sure?" })).toBeVisible();
  expect(button(he.payments.keep)).toHaveFocus();
  await user.keyboard("{Enter}");

  expect(button("Void: 75")).toHaveFocus();
  expect(action).not.toHaveBeenCalled();
});

it("runs once, however many times it is confirmed", async () => {
  let finish: () => void = () => undefined;
  const done = new Promise<void>((resolve) => (finish = resolve));
  const action = vi.fn(() => done);
  const user = open(action);

  await user.click(button("Void: 75"));
  await user.click(button(he.payments.confirmVoid));
  await user.click(button(he.payments.confirmVoid));
  await user.click(button(he.payments.keep));

  expect(action).toHaveBeenCalledTimes(1);
  expect(button(he.payments.confirmVoid)).toBeVisible();
  await act(async () => finish());
});

it("explains a failure and lets the user try again", async () => {
  const action = vi.fn(() => Promise.reject(new ApiError("server")));
  const user = open(action);

  await user.click(button("Void: 75"));
  await user.click(button(he.payments.confirmVoid));

  expect(await screen.findByText(he.errors.server)).toBeVisible();
  await user.click(button(he.payments.confirmVoid));
  expect(action).toHaveBeenCalledTimes(2);
});
