// @vitest-environment jsdom

import React from "react";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  cleanup,
  render,
  screen,
} from "@testing-library/react";

const navigation = vi.hoisted(() => ({
  status: null as string | null,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (name: string) =>
      name === "status" ? navigation.status : null,
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import ConfirmClient from "./ConfirmClient";

afterEach(() => {
  cleanup();
  navigation.status = null;
});

describe("Newsletter confirmation status presentation", () => {
  it.each([
    ["success", "Subscription confirmed"],
    ["ok", "Subscription confirmed"],
    ["invalid", "Link expired or already used"],
    ["missing", "Missing confirmation link"],
    ["marketing-preferences", "Subscription not confirmed"],
    ["unexpected", "Missing confirmation link"],
    [null, "Missing confirmation link"],
  ])("renders the correct result for status %s", (status, title) => {
    navigation.status = status;

    render(<ConfirmClient />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: new RegExp(title, "i"),
      })
    ).toBeTruthy();

    if (status === "marketing-preferences") {
      expect(
        screen.getByText(/current marketing preferences prevent/i)
      ).toBeTruthy();
    }

    if (status === "success" || status === "ok") {
      expect(
        screen.queryByText("Missing confirmation link")
      ).toBeNull();
    }

    expect(
      screen.getByRole("link", { name: "Back home" })
        .getAttribute("href")
    ).toBe("/");

    expect(
      screen.getByRole("link", { name: "Browse" })
        .getAttribute("href")
    ).toBe("/search");
  });
});