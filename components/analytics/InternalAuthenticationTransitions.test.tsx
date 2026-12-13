// @vitest-environment jsdom

import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  begin: vi.fn(),
  finish: vi.fn(),
  fetch: vi.fn(),
  assign: vi.fn(),
}));

vi.mock("@/lib/analytics/clientLaunchEligibilityRequest", () => ({
  beginAnalyticsAuthenticationTransition: mocks.begin,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/AuthShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/admin/AdminHeader", () => ({
  AdminHeader: () => null,
}));

import AdminLoginClient from
  "@/app/admin/(auth)/login/AdminLoginClient";

import BrandLoginClient from
  "@/app/brand/login/BrandLoginClient";

import AdminTopBar from
  "@/components/admin/AdminTopBar";

function deferredResponse() {
  let resolve!: (response: Response) => void;

  const promise = new Promise<Response>((complete) => {
    resolve = complete;
  });

  return { promise, resolve };
}

function fillLoginForm() {
  fireEvent.change(
    screen.getByPlaceholderText(/@/),
    {
      target: {
        value: "internal@example.invalid",
      },
    },
  );

  const passwordInput =
    document.querySelector<HTMLInputElement>(
      'input[type="password"]',
    );

  if (!passwordInput) {
    throw new Error("Password input unavailable");
  }

  fireEvent.change(passwordInput, {
    target: { value: "synthetic-test-password" },
  });
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.begin.mockReturnValue(mocks.finish);

  vi.stubGlobal("fetch", mocks.fetch);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("internal login analytics transitions", () => {
  const cases = [
    {
      role: "administrator",
      Component: AdminLoginClient,
      endpoint: "/api/admin/auth/login",
    },
    {
      role: "brand",
      Component: BrandLoginClient,
      endpoint: "/api/brand/auth/login",
    },
  ];

  it.each(cases)(
    "suspends analytics during pending $role authentication",
    async ({ Component, endpoint }) => {
      const pending = deferredResponse();

      mocks.fetch.mockReturnValue(pending.promise);

      render(<Component />);

      fillLoginForm();

      fireEvent.click(
        screen.getByRole("button", {
          name: /sign in/i,
        }),
      );

      expect(mocks.begin).toHaveBeenCalledOnce();

      expect(mocks.fetch).toHaveBeenCalledWith(
        endpoint,
        expect.objectContaining({
          method: "POST",
          credentials: "include",
        }),
      );

      expect(
        mocks.begin.mock.invocationCallOrder[0],
      ).toBeLessThan(
        mocks.fetch.mock.invocationCallOrder[0],
      );

      expect(mocks.finish).not.toHaveBeenCalled();

      await act(async () => {
        pending.resolve(
          new Response(
            JSON.stringify({
              error: "Synthetic login rejection",
            }),
            {
              status: 401,
              headers: {
                "content-type": "application/json",
              },
            },
          ),
        );
      });

      await waitFor(() => {
        expect(mocks.finish).toHaveBeenCalledOnce();
      });

      expect(
        screen.getByText("Synthetic login rejection"),
      ).toBeTruthy();

      const button = screen.getByRole("button", {
        name: /sign in/i,
      }) as HTMLButtonElement;

      expect(button.disabled).toBe(false);
    },
  );

  it("completes administrator transitions after network rejection", async () => {
    mocks.fetch.mockRejectedValue(
      new Error("Synthetic network failure"),
    );

    render(<AdminLoginClient />);

    fillLoginForm();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sign in/i,
      }),
    );

    await waitFor(() => {
      expect(mocks.finish).toHaveBeenCalledOnce();
    });

    expect(mocks.begin).toHaveBeenCalledOnce();

    expect(
      screen.getByText("Synthetic network failure"),
    ).toBeTruthy();
  });

  it.each(cases)(
    "completes $role authentication after an accepted response",
    async ({ Component }) => {
      const pending = deferredResponse();

      mocks.fetch.mockReturnValue(pending.promise);

      render(<Component />);

      fillLoginForm();

      fireEvent.click(
        screen.getByRole("button", {
          name: /sign in/i,
        }),
      );

      expect(mocks.finish).not.toHaveBeenCalled();

      await act(async () => {
        pending.resolve(
          new Response(
            JSON.stringify({ ok: true }),
            {
              status: 200,
              headers: {
                "content-type": "application/json",
              },
            },
          ),
        );
      });

      await waitFor(() => {
        expect(mocks.finish).toHaveBeenCalledOnce();
      });

      expect(mocks.begin).toHaveBeenCalledOnce();
    },
  );
});

describe("administrator logout analytics transition", () => {
  it.each([200, 500])(
    "suspends analytics until logout settles with HTTP %s",
    async (status) => {
      const pending = deferredResponse();

      mocks.fetch.mockReturnValue(pending.promise);

      render(
        <AdminTopBar
          unseenWaitlistCount={0}
          unseenApplicationsCount={0}
        />,
      );

      fireEvent.click(
        screen.getByRole("button", {
          name: /logout/i,
        }),
      );

      expect(mocks.begin).toHaveBeenCalledOnce();

      expect(mocks.fetch).toHaveBeenCalledWith(
        "/api/admin/auth/logout",
        { method: "POST" },
      );

      expect(
        mocks.begin.mock.invocationCallOrder[0],
      ).toBeLessThan(
        mocks.fetch.mock.invocationCallOrder[0],
      );

      expect(mocks.finish).not.toHaveBeenCalled();

      await act(async () => {
        pending.resolve(
          new Response(null, { status }),
        );
      });

      await waitFor(() => {
        expect(mocks.finish).toHaveBeenCalledOnce();
      });
    },
  );
});
