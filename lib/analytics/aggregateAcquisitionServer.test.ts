import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  record: vi.fn(),
}));

/*
 * Preserve the real policy resolver and request
 * adapter. Mock only the database persistence
 * boundary to prevent database connections.
 */
vi.mock(
  "./aggregateAcquisitionPersistence",
  () => ({
    recordAggregateAcquisition: mocks.record,
  })
);

import {
  collectPrelaunchAcquisition,
} from "./aggregateAcquisitionServer";

import {
  ANALYTICS_CONSENT_COOKIE,
  ANALYTICS_CONSENT_ACCEPTED,
  ANALYTICS_CONSENT_REJECTED,
} from "@/lib/analytics/consent";

import type {
  ResolvedLaunchAccess,
} from "@/lib/launch/resolveLaunchAccess";

const now =
  new Date("2026-12-01T12:00:00.000Z");

const restrictedAccess: ResolvedLaunchAccess = {
  phase: "PRE_LAUNCH",
  allowed: false,
  identity: {
    adminAuthenticated: false,
    brandAuthenticated: false,
    earlyAccessShopperEligible: false,
  },
};

function request(
  pathname = "/",
  headers: Record<string, string> = {},
  method = "GET"
): Request {
  return new Request(
    `https://www.veiloraclub.com${pathname}`,
    {
      method,
      headers: {
        accept: "text/html",
        "user-agent": "Mozilla/5.0 Chrome/130.0",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
        ...headers,
      },
    }
  );
}

describe("prelaunch acquisition server entry point", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.record.mockResolvedValue("recorded");

    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");
    vi.stubEnv("AGGREGATE_ACQUISITION_ENABLED", "true");
    vi.stubEnv(
      "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
      "false"
    );
  });

  afterEach(() => {
    expect(mocks.record).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it.each([
    undefined,
    "",
    "false",
    "TRUE",
    "1",
  ])(
    "does not inspect requests when disabled: %s",
    async (flag) => {
      vi.stubEnv(
        "AGGREGATE_ACQUISITION_ENABLED",
        flag
      );

      const inaccessibleRequest = {
        get method() {
          throw new Error("Unexpected method access");
        },
        get url() {
          throw new Error("Unexpected URL access");
        },
        get headers() {
          throw new Error("Unexpected header access");
        },
      } as unknown as Request;

      expect(
        await collectPrelaunchAcquisition(
          inaccessibleRequest
        )
      ).toBe("disabled");
    }
  );

  it("excludes public storefront mode", async () => {
    vi.stubEnv("LAUNCH_MODE", "false");

    expect(
      await collectPrelaunchAcquisition(request())
    ).toBe("excluded");
  });

  it("denies inconsistent launch access results", async () => {
    expect(
      await collectPrelaunchAcquisition(
        request(),
        {
          ...restrictedAccess,
          phase: "EARLY_ACCESS",
        }
      )
    ).toBe("not_authorised");
  });

  it("excludes an already authenticated administrator", async () => {
    expect(
      await collectPrelaunchAcquisition(
        request(),
        {
          ...restrictedAccess,
          allowed: true,
          identity: {
            ...restrictedAccess.identity,
            adminAuthenticated: true,
          },
        }
      )
    ).toBe("excluded");
  });

  it("excludes an already authenticated brand", async () => {
    expect(
      await collectPrelaunchAcquisition(
        request(),
        {
          ...restrictedAccess,
          allowed: true,
          identity: {
            ...restrictedAccess.identity,
            brandAuthenticated: true,
          },
        }
      )
    ).toBe("excluded");
  });

  it("excludes eligible early-access storefront shoppers", async () => {
    vi.stubEnv("EARLY_ACCESS_MODE", "true");

    expect(
      await collectPrelaunchAcquisition(
        request(),
        {
          phase: "EARLY_ACCESS",
          allowed: true,
          identity: {
            ...restrictedAccess.identity,
            earlyAccessShopperEligible: true,
          },
        }
      )
    ).toBe("excluded");
  });

  it.each([
    "POST",
    "HEAD",
    "PUT",
    "DELETE",
    "OPTIONS",
  ])(
    "excludes non-document method %s",
    async (method) => {
      expect(
        await collectPrelaunchAcquisition(
          request("/", {}, method)
        )
      ).toBe("excluded");
    }
  );

  it.each([
    "/brand-apply",
    "/b",
    "/shop",
    "/account/register",
    "/admin",
    "/brands/apply/success",
    "/privacy-policy",
    "/cookie-policy",
    "/api/waitlist",
    "/b/example/p/example",
  ])(
    "excludes unapproved path %s",
    async (pathname) => {
      expect(
        await collectPrelaunchAcquisition(
          request(pathname)
        )
      ).toBe("excluded");
    }
  );

  it.each([
    "/",
    "/brands/apply",
  ])(
    "keeps approved route %s denied before privacy approval",
    async (pathname) => {
      expect(
        await collectPrelaunchAcquisition(
          request(pathname, {
            referer: "https://www.instagram.com/",
          }),
          restrictedAccess,
          now
        )
      ).toBe("not_authorised");
    }
  );

  it("keeps restricted early-access traffic denied", async () => {
    vi.stubEnv("EARLY_ACCESS_MODE", "true");

    expect(
      await collectPrelaunchAcquisition(
        request(),
        {
          ...restrictedAccess,
          phase: "EARLY_ACCESS",
        }
      )
    ).toBe("not_authorised");
  });

  it("does not treat accepted analytics consent as aggregate privacy approval", async () => {
    expect(
      await collectPrelaunchAcquisition(
        request("/", {
          cookie:
            `${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_ACCEPTED}`,
        })
      )
    ).toBe("not_authorised");
  });

  it("respects existing optional analytics rejection", async () => {
    expect(
      await collectPrelaunchAcquisition(
        request("/", {
          cookie:
            `${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_REJECTED}`,
        })
      )
    ).toBe("not_authorised");
  });

  it("denies unresolved authentication markers", async () => {
    expect(
      await collectPrelaunchAcquisition(
        request("/", {
          cookie: "admin_authed=synthetic",
        })
      )
    ).toBe("not_authorised");
  });

  it("does not permit collection from untrusted approval headers", async () => {
    expect(
      await collectPrelaunchAcquisition(
        request("/", {
          "x-privacy-approved": "true",
          "x-objection-status": "not_objected",
          "x-collection-permitted": "true",
        })
      )
    ).toBe("not_authorised");
  });

  it("does not activate campaigns when both flags are enabled", async () => {
    vi.stubEnv(
      "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
      "true"
    );

    expect(
      await collectPrelaunchAcquisition(
        request(
          "/?utm_source=instagram&utm_campaign=launch"
        )
      )
    ).toBe("not_authorised");
  });

  it("does not grant collection for malformed consent", async () => {
    expect(
      await collectPrelaunchAcquisition(
        request("/", {
          cookie:
            `${ANALYTICS_CONSENT_COOKIE}=invalid`,
        })
      )
    ).toBe("not_authorised");
  });

  it("fails safely for a malformed request URL", async () => {
    const malformed = {
      method: "GET",
      url: "not-a-url",
      headers: new Headers(),
    } as Request;

    expect(
      await collectPrelaunchAcquisition(malformed)
    ).toBe("failed");
  });

  it("does not let request access failures interrupt the caller", async () => {
    const broken = {
      get method() {
        throw new Error("Request access failed");
      },
    } as unknown as Request;

    expect(
      await collectPrelaunchAcquisition(broken)
    ).toBe("failed");
  });
});
