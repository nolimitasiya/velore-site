import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  buildSiteUrl: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: mocks.transaction,
  },
}));

vi.mock("@/lib/config/siteUrl", () => ({
  buildSiteUrl: mocks.buildSiteUrl,
}));

import { GET } from "@/app/api/newsletter/confirm/route";
import { brandInvitedZoomEmail } from "../brand/invitedZoom";

const HOME = "https://www.veiloraclub.com";

describe("final email action safety", () => {
  beforeEach(() => {
    mocks.transaction.mockReset();
    mocks.buildSiteUrl.mockReset();

    mocks.buildSiteUrl.mockImplementation(
      (path: string) => HOME + path,
    );
  });

  it("preserves valid HTTPS scheduler links", () => {
    const html = brandInvitedZoomEmail({
      firstName: "Fictional",
      schedulerUrl:
        "https://example.invalid/book?brand=test&source=email",
    }).html;

    expect(html).toContain(
      'href="https://example.invalid/book?brand=test&amp;source=email"',
    );
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,test",
    "http://example.invalid/book",
    "//example.invalid/book",
    "https://user:pass@example.invalid/book",
  ])("rejects unsafe scheduler destination %s", (schedulerUrl) => {
    expect(() =>
      brandInvitedZoomEmail({ schedulerUrl }),
    ).toThrow();
  });

  it("preserves meeting invitations without a booking URL", () => {
    const html = brandInvitedZoomEmail({
      firstName: "Fictional",
    }).html;

    expect(html).toContain("Simply reply to this email");
    expect(html).not.toContain("Choose a time");
  });

  it("redirects unexpected confirmation failures to the branded error page", async () => {
    mocks.transaction.mockRejectedValue(
      new Error("Synthetic database failure"),
    );

    const response = await GET(
      new Request(
        `${HOME}/api/newsletter/confirm?token=fictional-token`,
      ),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      `${HOME}/newsletter/confirm?status=error`,
    );
  });

  it("does not expose the original confirmation token in an error redirect", async () => {
    mocks.transaction.mockRejectedValue(
      new Error("Synthetic failure"),
    );

    const response = await GET(
      new Request(
        `${HOME}/api/newsletter/confirm?token=private-fictional-marker`,
      ),
    );

    expect(response.headers.get("location")).not.toContain(
      "private-fictional-marker",
    );
  });

  it("retains HTTP 503 when a safe site URL is unavailable", async () => {
    mocks.buildSiteUrl.mockImplementation(() => {
      throw new Error("Synthetic configuration failure");
    });

    const response = await GET(
      new Request(
        `${HOME}/api/newsletter/confirm?token=fictional-token`,
      ),
    );

    expect(response.status).toBe(503);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("preserves missing-token handling", async () => {
    const response = await GET(
      new Request(`${HOME}/api/newsletter/confirm`),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      `${HOME}/newsletter/confirm?status=missing`,
    );
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});