import { afterEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));

vi.mock("./RegisterClient", () => ({
  default: () => null,
}));

import AccountRegisterPage from "./page";
import { dynamic } from "./page";

describe("server registration page launch policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    mocks.redirect.mockReset();
  });

  it("uses dynamic request-time launch phase resolution", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("redirects all pre-launch registration page requests", () => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");

    mocks.redirect.mockImplementation(() => {
      throw new Error("TEST_REDIRECT");
    });

    expect(() => AccountRegisterPage()).toThrow("TEST_REDIRECT");

    expect(mocks.redirect).toHaveBeenCalledExactlyOnceWith(
      "/?locked=1"
    );
  });

  it.each([
    ["true", "true", true],
    ["false", "false", false],
  ])(
    "supplies the correct invitation requirement for %s/%s",
    (launch, early, invitationRequired) => {
      vi.stubEnv("LAUNCH_MODE", launch);
      vi.stubEnv("EARLY_ACCESS_MODE", early);

      const result = AccountRegisterPage() as ReactElement<{
        children: ReactElement<{
          invitationRequired: boolean;
        }>;
      }>;

      expect(isValidElement(result)).toBe(true);

      expect(
        result.props.children.props.invitationRequired
      ).toBe(invitationRequired);

      expect(mocks.redirect).not.toHaveBeenCalled();
    }
  );
});
