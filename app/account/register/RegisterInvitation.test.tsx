// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("@/components/AuthShell", () => ({ default: ({ children }: {children: ReactNode}) => <main>{children}</main> }));
import RegisterClient from "./RegisterClient";
const token = "ab".repeat(32);
const fetchMock = vi.fn();
describe("registration invitation consumer", () => {
  beforeEach(() => {
    fetchMock.mockReset();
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
    expect((screen.getByRole("button", {name:/Create account/}) as HTMLButtonElement).disabled).toBe(true);
  });
  it("keeps ordinary signup editable", () => {
    window.history.replaceState(null,"","/account/register");
    render(<RegisterClient/>);
    expect((screen.getByPlaceholderText("name@example.com") as HTMLInputElement).readOnly).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
