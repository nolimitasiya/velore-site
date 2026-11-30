import { describe, expect, it } from "vitest";
import { buildRegistrationInvitationPath, readRegistrationInvitation } from "./registrationInvitationLink";
const token = "ab".repeat(32);
describe("registration invitation links", () => {
  it("keeps newly issued tokens in the fragment, not HTTP request URLs", () => {
    const url = new URL(buildRegistrationInvitationPath(token), "https://www.veiloraclub.com");
    expect(url.pathname).toBe("/account/register");
    expect(url.search).toBe("");
    expect(url.hash).toBe(`#invite=${token}`);
    expect(readRegistrationInvitation(url.search, url.hash)).toBe(token);
  });
  it("retains existing query links", () => expect(readRegistrationInvitation(`invite=${token}`, "")).toBe(token));
  it("preserves ordinary registration", () => expect(readRegistrationInvitation("utm_source=instagram", "#form")).toBeNull());
  it.each(["", "bad", "A".repeat(64), "a".repeat(65)])("rejects malformed token %s", value => {
    expect(readRegistrationInvitation("", `#invite=${value}`)).toBe("");
    expect(() => buildRegistrationInvitationPath(value)).toThrow();
  });
  it("rejects duplicate query or fragment tokens", () => {
    expect(readRegistrationInvitation(`invite=${token}&invite=${token}`, "")).toBe("");
    expect(readRegistrationInvitation("", `#invite=${token}&invite=${token}`)).toBe("");
  });
  it("rejects simultaneous query and fragment tokens", () => expect(readRegistrationInvitation(`invite=${token}`, `#invite=${token}`)).toBe(""));
});
