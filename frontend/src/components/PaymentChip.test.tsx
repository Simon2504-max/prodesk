import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { he } from "../i18n/he";
import { PaymentChip, type PaymentChipStatus } from "./StatusChip";

it.each(Object.keys(he.paymentStatus) as PaymentChipStatus[])(
  "shows %s with a text and an icon",
  (status) => {
    render(<PaymentChip status={status} />);

    const chip = screen.getByText(he.paymentStatus[status]);
    expect(chip).toBeVisible();
    expect(chip.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  },
);
