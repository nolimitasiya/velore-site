// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";

const mocks = vi.hoisted(() => ({
  resolveLaunchAccess: vi.fn(),
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: mocks.resolveLaunchAccess,
}));

vi.mock("@/components/SiteShell", () => ({
  default: ({ children }: { children: ReactNode }) => (
    <div data-testid="storefront-shell">
      <div data-testid="storefront-navigation" />
      <div data-testid="cookie-banner" />
      <div data-testid="google-analytics" />
      <div data-testid="session-bootstrap" />
      <div data-testid="newsletter-modal" />
      <div data-testid="preferences-modal" />
      {children}
    </div>
  ),
}));

vi.mock("@/components/CookieSettings", () => ({
  default: () => (
    <button type="button">Cookie Settings</button>
  ),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: ReactNode;
  }) => <a href={href}>{children}</a>,
}));

import LegalPageShell from "./LegalPageShell";

async function renderLegalPage() {
  const element = await LegalPageShell({
    children: <article>Existing legal content</article>,
  });

  return render(element);
}

function expectMinimalPresentation() {
  expect(
    screen.queryByTestId("storefront-shell")
  ).toBeNull();

  expect(
    screen.queryByTestId("storefront-navigation")
  ).toBeNull();

  expect(
    screen.queryByTestId("cookie-banner")
  ).toBeNull();

  expect(
    screen.queryByTestId("google-analytics")
  ).toBeNull();

  expect(
    screen.queryByTestId("session-bootstrap")
  ).toBeNull();

  expect(
    screen.queryByTestId("newsletter-modal")
  ).toBeNull();

  expect(
    screen.queryByTestId("preferences-modal")
  ).toBeNull();

  expect(
    screen.getByText("Existing legal content")
  ).toBeTruthy();
}

describe("LegalPageShell launch presentation", () => {
  beforeEach(() => {
    mocks.resolveLaunchAccess.mockReset();
  });

  afterEach(() => {
    cleanup();

    document.cookie =
      "vc_cookie_consent=; Max-Age=0; Path=/";
  });

  it.each([
    ["anonymous pre-launch visitor", "PRE_LAUNCH"],
    ["non-invited early-access visitor", "EARLY_ACCESS"],
  ])("uses minimal presentation for %s", async (_, phase) => {
    mocks.resolveLaunchAccess.mockResolvedValue({
      allowed: false,
      phase,
    });

    await renderLegalPage();

    expectMinimalPresentation();
  });

  it.each([
    ["pre-launch administrator", "PRE_LAUNCH"],
    ["pre-launch brand partner", "PRE_LAUNCH"],
    ["eligible early-access shopper", "EARLY_ACCESS"],
    ["authorised early-access administrator", "EARLY_ACCESS"],
    ["authorised early-access brand partner", "EARLY_ACCESS"],
    ["public shopper", "PUBLIC"],
  ])("preserves the existing shell for %s", async (_, phase) => {
    mocks.resolveLaunchAccess.mockResolvedValue({
      allowed: true,
      phase,
    });

    await renderLegalPage();

    expect(
      screen.getByTestId("storefront-shell")
    ).toBeTruthy();

    expect(
      screen.getByText("Existing legal content")
    ).toBeTruthy();
  });

  it("keeps Cookie Settings available to restricted visitors", async () => {
    mocks.resolveLaunchAccess.mockResolvedValue({
      allowed: false,
      phase: "PRE_LAUNCH",
    });

    await renderLegalPage();

    expect(
      screen.getByRole("button", {
        name: "Cookie Settings",
      })
    ).toBeTruthy();
  });

  it("preserves public legal navigation", async () => {
    mocks.resolveLaunchAccess.mockResolvedValue({
      allowed: false,
      phase: "PRE_LAUNCH",
    });

    await renderLegalPage();

    const footer = within(
      screen.getByRole("contentinfo")
    );

    expect(
      footer.getByRole("link", {
        name: "Privacy Policy",
      }).getAttribute("href")
    ).toBe("/privacy-policy");

    expect(
      footer.getByRole("link", {
        name: "Cookie Policy",
      }).getAttribute("href")
    ).toBe("/cookie-policy");

    expect(
      screen.getByRole("link", {
        name: "Back to homepage",
      }).getAttribute("href")
    ).toBe("/");
  });

  it("does not expose storefront components with saved consent but denied access", async () => {
    document.cookie =
      "vc_cookie_consent=accepted; Path=/";

    mocks.resolveLaunchAccess.mockResolvedValue({
      allowed: false,
      phase: "EARLY_ACCESS",
    });

    await renderLegalPage();

    expectMinimalPresentation();
  });

  it("does not fall back to storefront access when resolution fails", async () => {
    mocks.resolveLaunchAccess.mockRejectedValue(
      new Error("Access resolution failed")
    );

    await expect(
      LegalPageShell({
        children: <article>Existing legal content</article>,
      })
    ).rejects.toThrow("Access resolution failed");

    expect(
      screen.queryByTestId("storefront-shell")
    ).toBeNull();
  });
});
