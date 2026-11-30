import { describe, expect, it } from "vitest";
import {
  generateWaitlistInvitationToken,
  hashWaitlistInvitationToken,
  getWaitlistInvitationExpiry,
} from "./invitationToken";

describe("waitlist invitation token security", () => {
  it("generates a 64-character hexadecimal token", () => {
    const token = generateWaitlistInvitationToken();

    expect(token).toMatch(/^[a-f0-9]{64}$/);
  });

  it("generates unique tokens", () => {
    const tokens = new Set(
      Array.from(
        { length: 100 },
        () => generateWaitlistInvitationToken()
      )
    );

    expect(tokens.size).toBe(100);
  });

  it("hashes tokens consistently without storing the raw token", () => {
    const token = generateWaitlistInvitationToken();

    const hash = hashWaitlistInvitationToken(token);

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(token);
    expect(hashWaitlistInvitationToken(token)).toBe(hash);
  });

  it("rejects malformed tokens", () => {
    expect(() =>
      hashWaitlistInvitationToken("invalid-token")
    ).toThrow("Invalid waitlist invitation token");
  });

  it("sets expiry seven days after issuance", () => {
    const issuedAt = new Date("2026-11-19T12:00:00.000Z");

    expect(
      getWaitlistInvitationExpiry(issuedAt).toISOString()
    ).toBe("2026-11-26T12:00:00.000Z");
  });
});
