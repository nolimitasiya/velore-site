import {
  describe,
  expect,
  it,
} from "vitest";

import {
  renderToStaticMarkup,
} from "react-dom/server";

import type {
  PrelaunchAcquisitionResponse,
} from "@/lib/analytics/aggregateAcquisitionReportService";

import PrelaunchAcquisitionReport
  from "./PrelaunchAcquisitionReport";

function fixture(
  overrides: Partial<PrelaunchAcquisitionResponse> = {}
): PrelaunchAcquisitionResponse {
  return {
    status: "disabled",
    collectionStatus: "disabled",
    timezone: "Europe/London",
    period: {
      from: "2026-12-01",
      to: "2026-12-02",
    },
    report: {
      measurement: "landing_requests",
      totalRequests: 0,
      sources: [],
    },
    ...overrides,
  };
}

function render(
  acquisition?: PrelaunchAcquisitionResponse | null,
  waitlistRegistrations = 80
) {
  return renderToStaticMarkup(
    <PrelaunchAcquisitionReport
      acquisition={acquisition}
      waitlistRegistrations={waitlistRegistrations}
    />
  );
}

describe("pre-launch acquisition dashboard", () => {
  it("renders the dedicated reporting section", () => {
    const html = render(fixture());

    expect(html).toContain(
      "Pre-launch acquisition"
    );

    expect(html).toContain(
      "Total landing requests"
    );

    expect(html).toContain(
      "Waitlist registrations"
    );

    expect(html).toContain(
      "Traffic sources"
    );
  });

  it("does not show misleading zero traffic while disabled", () => {
    const html = render(fixture());

    expect(html).toContain(
      "Collection disabled"
    );

    expect(html).toContain(
      "Not collecting"
    );

    expect(html).toContain(
      "New requests are not being counted"
    );
  });

  it("identifies pending privacy authorisation", () => {
    const html = render(
      fixture({
        status: "pending_authorisation",
        collectionStatus: "pending_authorisation",
      })
    );

    expect(html).toContain(
      "Pending authorisation"
    );

    expect(html).toContain(
      "awaiting privacy authorisation"
    );

    expect(html).toContain(
      "Not collecting"
    );
  });

  it("handles unavailable reporting", () => {
    const html = render(
      fixture({
        status: "unavailable",
        report: null,
      })
    );

    expect(html).toContain(
      "Reporting unavailable"
    );

    expect(html).toContain(
      "This does not mean that no traffic was received"
    );

    expect(html).not.toContain(
      "Not collecting"
    );
  });

  it("supports an older API response without aggregate data", () => {
    const html = render(undefined);

    expect(html).toContain(
      "Reporting unavailable"
    );

    expect(html).toContain(
      "Waitlist registrations"
    );
  });

  it("supports a null aggregate response", () => {
    expect(render(null)).toContain(
      "Reporting unavailable"
    );
  });

  it("preserves historical aggregate counts while disabled", () => {
    const html = render(
      fixture({
        report: {
          measurement: "landing_requests",
          totalRequests: 1000,
          sources: [
            {
              source: "instagram",
              requests: 750,
              percentage: 75,
            },
            {
              source: "google",
              requests: 250,
              percentage: 25,
            },
          ],
        },
      })
    );

    expect(html).toContain("1,000");
    expect(html).toContain("Instagram");
    expect(html).toContain("Google");
    expect(html).toContain("750");
    expect(html).toContain("250");
    expect(html).toContain("75.0%");
    expect(html).toContain("25.0%");

    expect(html).toContain(
      "Previously recorded aggregate requests"
    );

    expect(html).not.toContain(
      "Not collecting"
    );
  });

  it("keeps historical counts visible during pending authorisation", () => {
    const html = render(
      fixture({
        status: "pending_authorisation",
        collectionStatus: "pending_authorisation",
        report: {
          measurement: "landing_requests",
          totalRequests: 50,
          sources: [
            {
              source: "google",
              requests: 50,
              percentage: 100,
            },
          ],
        },
      })
    );

    expect(html).toContain(
      "Pending authorisation"
    );

    expect(html).toContain(
      "Previously recorded aggregate requests"
    );

    expect(html).toContain("Google");
    expect(html).toContain("100.0%");
  });

  it.each([
    ["instagram", "Instagram"],
    ["tiktok", "TikTok"],
    ["linkedin", "LinkedIn"],
    ["pinterest", "Pinterest"],
    ["facebook", "Facebook"],
    ["google", "Google"],
    ["bing", "Bing"],
    ["youtube", "YouTube"],
    ["referral", "Other referrals"],
    ["unknown", "Direct / unknown"],
  ] as const)(
    "formats approved source %s",
    (source, label) => {
      const html = render(
        fixture({
          report: {
            measurement: "landing_requests",
            totalRequests: 10,
            sources: [
              {
                source,
                requests: 10,
                percentage: 100,
              },
            ],
          },
        })
      );

      expect(html).toContain(label);
    }
  );

  it("does not expose unexpected source labels", () => {
    const html = render(
      fixture({
        report: {
          measurement: "landing_requests",
          totalRequests: 10,
          sources: [
            {
              source:
                "private@example.com" as "unknown",
              requests: 10,
              percentage: 100,
            },
          ],
        },
      })
    );

    expect(html).toContain(
      "Direct / unknown"
    );

    expect(html).not.toContain(
      "private@example.com"
    );
  });

  it("keeps waitlist registrations independent", () => {
    const html = render(
      fixture(),
      1234
    );

    expect(html).toContain("1,234");

    expect(html).toContain(
      "independent measures"
    );

    expect(html).toContain(
      "not linked to"
    );

    expect(html).not.toContain(
      "Waitlist CVR"
    );
  });

  it("formats a single-day reporting period", () => {
    const html = render(fixture());

    expect(html).toContain(
      "1 Dec 2026"
    );

    expect(html).not.toContain(
      "2 Dec 2026"
    );
  });

  it("displays the inclusive end of a multi-day period", () => {
    const html = render(
      fixture({
        period: {
          from: "2026-11-25",
          to: "2026-12-02",
        },
      })
    );

    expect(html).toContain(
      "25 Nov 2026 - 1 Dec 2026"
    );

    expect(html).not.toContain(
      "2 Dec 2026"
    );
  });

  it("displays calendar dates across a clock change", () => {
    const html = render(
      fixture({
        period: {
          from: "2026-03-28",
          to: "2026-03-31",
        },
      })
    );

    expect(html).toContain(
      "28 Mar 2026 - 30 Mar 2026"
    );
  });

  it.each([
    {
      from: "",
      to: "",
    },
    {
      from: "2026-02-30",
      to: "2026-03-02",
    },
    {
      from: "2026-12-03",
      to: "2026-12-01",
    },
    {
      from: "invalid",
      to: "2026-12-01",
    },
  ])(
    "does not render invalid reporting dates",
    (period) => {
      const html = render(
        fixture({ period })
      );

      expect(html).not.toContain(
        "Traffic reporting period:"
      );

      expect(html).not.toContain(
        "Invalid Date"
      );
    }
  );

  it("distinguishes requests from unique visitors and sessions", () => {
    const html = render(fixture());

    expect(html).toContain(
      "not unique visitors or sessions"
    );

    expect(html).toContain(
      "Repeat requests may be counted"
    );
  });

  it("does not describe the counters as waitlist-only traffic", () => {
    const html = render(fixture());

    expect(html).toContain(
      "homepage and brand"
    );

    expect(html).toContain(
      "application landing page"
    );
  });

  it("discloses the reporting calendar distinction", () => {
    const html = render(fixture());

    expect(html).toContain(
      "Traffic uses"
    );

    expect(html).toContain(
      "London calendar dates"
    );

    expect(html).toContain(
      "retain their original date"
    );
  });

  it("does not display historical data when reporting is unavailable", () => {
    const html = render(
      fixture({
        status: "unavailable",
        report: {
          measurement: "landing_requests",
          totalRequests: 987654,
          sources: [
            {
              source: "instagram",
              requests: 987654,
              percentage: 100,
            },
          ],
        },
      })
    );

    expect(html).not.toContain("987,654");
    expect(html).not.toContain("Instagram");
    expect(html).toContain(
      "Traffic statistics unavailable"
    );
  });
});
