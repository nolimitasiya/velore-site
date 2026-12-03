// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const navigation = vi.hoisted(() => ({
  replace: vi.fn(),
}));
const router = { replace: navigation.replace };
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => router,
}));
vi.mock("@/components/AuthShell", () => ({ default: ({ children }: {children: ReactNode}) => <main>{children}</main> }));
import RegisterClient from "./RegisterClient";
const token = "ab".repeat(32);
const fetchMock = vi.fn();
describe("registration invitation consumer", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    navigation.replace.mockReset();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({name:"First Last",email:"fixture@example.invalid"}),{status:200}));
    vi.stubGlobal("fetch",fetchMock);
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null,"","/"); });
  it.each([`#invite=${token}`, `?invite=${token}`])("validates and prefills %s without opting into marketing", async suffix => {
    window.history.replaceState(null,"","/account/register"+suffix);
    render(<RegisterClient/>);
    await waitFor(() => expect(screen.getByDisplayValue("fixture@example.invalid")).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/account/auth/invitation",expect.objectContaining({method:"POST",cache:"no-store",body:JSON.stringify({token})}));
    expect((screen.getByDisplayValue("fixture@example.invalid") as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByDisplayValue("First") as HTMLInputElement).readOnly).toBe(false);
    expect(screen.getByDisplayValue("Last")).toBeTruthy();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  });
  it("rejects ambiguous invitation before network validation", async () => {
    window.history.replaceState(null,"",`/account/register?invite=${token}#invite=${token}`);
    render(<RegisterClient/>);
    await screen.findByText("This invitation is invalid, expired or unavailable.");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", {name:/Create account/})).toBeNull();
    expect(screen.getByRole("link", {name:"Create an account"}).getAttribute("href")).toBe("/account/register");
  });
  it("keeps ordinary signup editable", () => {
    window.history.replaceState(null,"","/account/register");
    render(<RegisterClient/>);
    expect((screen.getByPlaceholderText("name@example.com") as HTMLInputElement).readOnly).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("invitation-only early-access presentation", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    navigation.replace.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it("redirects ordinary early-access visitors without showing a registration form", async () => {
    window.history.replaceState(null, "", "/account/register");
    render(<RegisterClient invitationRequired />);

    await waitFor(() =>
      expect(navigation.replace).toHaveBeenCalledWith("/?locked=1")
    );

    expect(screen.queryByPlaceholderText("name@example.com")).toBeNull();
    expect(screen.queryByRole("button", { name: /Create account/ })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([`#invite=${token}`, `?invite=${token}`])(
    "preserves valid early-access invitation registration %s",
    async (suffix) => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({
          name: "First Last",
          email: "fixture@example.invalid",
        }), { status: 200 })
      );

      window.history.replaceState(null, "", "/account/register" + suffix);

      render(<RegisterClient invitationRequired />);

      await screen.findByDisplayValue("fixture@example.invalid");

      expect(navigation.replace).not.toHaveBeenCalled();
      expect(
        (screen.getByDisplayValue("fixture@example.invalid") as HTMLInputElement).readOnly
      ).toBe(true);

      expect(
        (screen.getByDisplayValue("First") as HTMLInputElement).readOnly
      ).toBe(false);

      expect(
        (screen.getByRole("checkbox") as HTMLInputElement).checked
      ).toBe(false);
    }
  );

  it("does not show the registration form while validation remains pending", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));

    window.history.replaceState(null, "", `/account/register#invite=${token}`);

    render(<RegisterClient invitationRequired />);

    await screen.findByText("Validating your invitation...");

    expect(screen.queryByPlaceholderText("name@example.com")).toBeNull();
    expect(screen.queryByRole("button", { name: /Create account/ })).toBeNull();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("does not show a form for a rejected invitation", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "Invalid invitation" }), {
        status: 400,
      })
    );

    window.history.replaceState(null, "", `/account/register#invite=${token}`);

    render(<RegisterClient invitationRequired />);

    await screen.findByRole("alert");

    expect(screen.queryByPlaceholderText("name@example.com")).toBeNull();
    expect(screen.queryByRole("button", { name: /Create account/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Return to waitlist" })).toBeTruthy();
  });

  it("rejects an ambiguous early-access invitation without a provider request", async () => {
    window.history.replaceState(
      null,
      "",
      `/account/register?invite=${token}#invite=${token}`
    );

    render(<RegisterClient invitationRequired />);

    await screen.findByRole("alert");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Create account/ })).toBeNull();
  });
});
