// @vitest-environment node

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { NextRequest } from "next/server";

import { POST } from "./route";
import * as route from "./route";

const ORIGIN = "https://veiloraclub.com";

const ENDPOINT =
  `${ORIGIN}/api/events/consent`;

const COOKIE_NAMES = [
  "vc_session",
  "vc_attribution",
];

type RequestOptions = {
  origin?: string | null;
  fetchSite?: string | null;
  cookie?: string;
  url?: string;
};

function request(
  options: RequestOptions = {},
): NextRequest {
  const headers = new Headers();

  const origin =
    options.origin === undefined
      ? ORIGIN
      : options.origin;

  const fetchSite =
    options.fetchSite === undefined
      ? "same-origin"
      : options.fetchSite;

  if (origin !== null) {
    headers.set("origin", origin);
  }

  if (fetchSite !== null) {
    headers.set("sec-fetch-site", fetchSite);
  }

  if (options.cookie !== undefined) {
    headers.set("cookie", options.cookie);
  }

  return new NextRequest(
    options.url ?? ENDPOINT,
    {
      method: "POST",
      headers,
    },
  );
}

async function expectClearance(
  response: Awaited<ReturnType<typeof POST>>,
  secure = false,
): Promise<void> {
  expect(response.status).toBe(200);

  await expect(response.json())
    .resolves.toEqual({ ok: true });

  expect(
    response.headers.get("cache-control"),
  ).toBe("no-store");

  const cookies = response.cookies.getAll();

  expect(
    cookies.map((cookie) => cookie.name).sort(),
  ).toEqual([...COOKIE_NAMES].sort());

  for (const name of COOKIE_NAMES) {
    const cookie = response.cookies.get(name);

    expect(cookie).toBeDefined();

    expect(cookie).toMatchObject({
      name,
      value: "",
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    expect(cookie?.expires)
      .toEqual(new Date(0));
  }

  const header =
    response.headers.get("set-cookie");

  expect(header).not.toBeNull();

  expect(header).toContain("vc_session=");
  expect(header).toContain("vc_attribution=");

  expect(
    header?.match(/Max-Age=0/gi),
  ).toHaveLength(2);

  expect(
    header?.match(/HttpOnly/gi),
  ).toHaveLength(2);

  expect(
    header?.match(/SameSite=lax/gi),
  ).toHaveLength(2);

  expect(
    header?.match(/Path=\//gi),
  ).toHaveLength(2);

  if (secure) {
    expect(
      header?.match(/;\s*Secure\b/gi),
    ).toHaveLength(2);
  } else {
    expect(header)
      .not.toMatch(/;\s*Secure\b/i);
  }
}

async function expectForbidden(
  response: Awaited<ReturnType<typeof POST>>,
): Promise<void> {
  expect(response.status).toBe(403);

  await expect(response.json())
    .resolves.toEqual({
      ok: false,
      error: "Forbidden",
    });

  expect(
    response.headers.get("cache-control"),
  ).toBe("no-store");

  expect(
    response.headers.get("set-cookie"),
  ).toBeNull();

  expect(response.cookies.getAll())
    .toHaveLength(0);
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Analytics cookie clearance", () => {
  it("clears both analytics cookies for a same-origin request", async () => {
    await expectClearance(
      await POST(request()),
    );
  });

  it("succeeds without existing analytics cookies or authentication", async () => {
    const req = request();

    expect(req.headers.get("cookie"))
      .toBeNull();

    await expectClearance(
      await POST(req),
    );
  });

  it("clears both identifiers when only a session cookie exists", async () => {
    await expectClearance(
      await POST(
        request({
          cookie: "vc_session=old-session",
        }),
      ),
    );
  });

  it("clears both identifiers when only an attribution cookie exists", async () => {
    await expectClearance(
      await POST(
        request({
          cookie: "vc_attribution=old-attribution",
        }),
      ),
    );
  });

  it("preserves authentication and functional preference cookies", async () => {
    const response = await POST(
      request({
        cookie: [
          "vc_session=old-session",
          "vc_attribution=old-attribution",
          "shopper_authed=shopper-token",
          "admin_authed=admin-token",
          "brand_authed=brand-token",
          "brand_id=brand-123",
          "vc_country=GB",
          "vc_currency=GBP",
          "dalra_country=GB",
          "dalra_currency=GBP",
        ].join("; "),
      }),
    );

    const header =
      response.headers.get("set-cookie") ?? "";

    for (const name of [
      "shopper_authed",
      "admin_authed",
      "brand_authed",
      "brand_id",
      "vc_country",
      "vc_currency",
      "dalra_country",
      "dalra_currency",
    ]) {
      expect(header)
        .not.toContain(`${name}=`);
    }

    await expectClearance(response);
  });

  it("does not overwrite the accepted consent preference", async () => {
    await expectClearance(
      await POST(
        request({
          cookie:
            "vc_cookie_consent=accepted; vc_session=old",
        }),
      ),
    );
  });

  it("does not overwrite the rejected consent preference", async () => {
    await expectClearance(
      await POST(
        request({
          cookie:
            "vc_cookie_consent=rejected; vc_session=old",
        }),
      ),
    );
  });

  it("is idempotent across repeated clearance requests", async () => {
    const first = await POST(
      request({
        cookie:
          "vc_session=old; vc_attribution=old",
      }),
    );

    const second = await POST(request());

    expect(first.headers.get("set-cookie"))
      .toBe(second.headers.get("set-cookie"));

    await expectClearance(first);
    await expectClearance(second);
  });
});

describe("Request origin validation", () => {
  it.each([
    {
      label: "missing origin",
      origin: null,
    },
    {
      label: "empty origin",
      origin: "",
    },
    {
      label: "opaque origin",
      origin: "null",
    },
    {
      label: "unrelated origin",
      origin: "https://unrelated.example",
    },
    {
      label: "same-site subdomain",
      origin: "https://other.veiloraclub.com",
    },
    {
      label: "different scheme",
      origin: "http://veiloraclub.com",
    },
    {
      label: "different port",
      origin: "https://veiloraclub.com:8443",
    },
    {
      label: "origin containing a path",
      origin: "https://veiloraclub.com/path",
    },
  ])("rejects $label", async ({ origin }) => {
    await expectForbidden(
      await POST(
        request({ origin }),
      ),
    );
  });

  it.each([
    "cross-site",
    "same-site",
    "none",
    "invalid",
  ])(
    "rejects Sec-Fetch-Site=%s despite matching Origin",
    async (fetchSite) => {
      await expectForbidden(
        await POST(
          request({ fetchSite }),
        ),
      );
    },
  );

  it("accepts a matching Origin when Fetch Metadata is absent", async () => {
    await expectClearance(
      await POST(
        request({ fetchSite: null }),
      ),
    );
  });
});

describe("Deployment and HTTP boundaries", () => {
  it("uses Secure cookie deletion attributes in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    await expectClearance(
      await POST(request()),
      true,
    );
  });

  it("supports a matching local development origin and port", async () => {
    const origin = "http://localhost:3000";

    await expectClearance(
      await POST(
        request({
          origin,
          url:
            `${origin}/api/events/consent`,
        }),
      ),
    );
  });

  it("exports only POST as an HTTP method handler", () => {
    const methods = Object.keys(route)
      .filter((name) =>
        [
          "GET",
          "POST",
          "PUT",
          "PATCH",
          "DELETE",
          "HEAD",
          "OPTIONS",
        ].includes(name),
      );

    expect(methods).toEqual(["POST"]);
  });
});

describe("Explicit server-side withdrawal", () => {
  const withdrawalUrl =
    `${ENDPOINT}?action=withdraw`;

  async function expectWithdrawal(
    response: Awaited<ReturnType<typeof POST>>,
    secure = false,
  ): Promise<void> {
    expect(response.status).toBe(200);

    await expect(response.json())
      .resolves.toEqual({ ok: true });

    expect(
      response.headers.get("cache-control"),
    ).toBe("no-store");

    expect(
      response.cookies.getAll()
        .map((cookie) => cookie.name)
        .sort(),
    ).toEqual([
      "vc_attribution",
      "vc_cookie_consent",
      "vc_session",
    ]);

    expect(
      response.cookies.get("vc_cookie_consent"),
    ).toMatchObject({
      name: "vc_cookie_consent",
      value: "rejected",
      httpOnly: false,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 31536000,
    });

    for (const name of COOKIE_NAMES) {
      expect(
        response.cookies.get(name),
      ).toMatchObject({
        name,
        value: "",
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
        expires: new Date(0),
      });
    }

    const header =
      response.headers.get("set-cookie") ?? "";

    expect(header)
      .toContain("vc_cookie_consent=rejected");

    expect(header)
      .toContain("Max-Age=31536000");

    expect(
      header.match(/HttpOnly/gi),
    ).toHaveLength(2);

    expect(
      header.match(/Max-Age=0/gi),
    ).toHaveLength(2);

    if (secure) {
      expect(
        header.match(/;\s*Secure\b/gi),
      ).toHaveLength(3);
    } else {
      expect(header)
        .not.toMatch(/;\s*Secure\b/i);
    }
  }

  it.each([
    {
      label: "accepted preference",
      cookie: "vc_cookie_consent=accepted",
    },
    {
      label: "rejected preference",
      cookie: "vc_cookie_consent=rejected",
    },
    {
      label: "missing preference",
      cookie: undefined,
    },
    {
      label: "invalid preference",
      cookie: "vc_cookie_consent=invalid",
    },
    {
      label: "conflicting preferences",
      cookie:
        "vc_cookie_consent=accepted; " +
        "vc_cookie_consent=rejected",
    },
  ])(
    "issues rejection and clearance for $label",
    async ({ cookie }) => {
      await expectWithdrawal(
        await POST(
          request({
            url: withdrawalUrl,
            cookie,
          }),
        ),
      );
    },
  );

  it("preserves authentication and functional preferences", async () => {
    await expectWithdrawal(
      await POST(
        request({
          url: withdrawalUrl,
          cookie: [
            "vc_cookie_consent=accepted",
            "vc_session=old-session",
            "vc_attribution=old-attribution",
            "shopper_authed=shopper-token",
            "admin_authed=admin-token",
            "brand_authed=brand-token",
            "brand_id=brand-123",
            "vc_country=GB",
            "vc_currency=GBP",
            "dalra_country=GB",
            "dalra_currency=GBP",
          ].join("; "),
        }),
      ),
    );
  });

  it("issues the same withdrawal instructions repeatedly", async () => {
    await expectWithdrawal(
      await POST(
        request({
          url: withdrawalUrl,
          cookie:
            "vc_cookie_consent=accepted",
        }),
      ),
    );

    await expectWithdrawal(
      await POST(
        request({
          url: withdrawalUrl,
          cookie:
            "vc_cookie_consent=rejected",
        }),
      ),
    );
  });

  it("uses Secure attributes for all three cookies in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    await expectWithdrawal(
      await POST(
        request({
          url: withdrawalUrl,
        }),
      ),
      true,
    );
  });

  it.each([
    {
      label: "missing origin",
      origin: null,
      fetchSite: "same-origin",
    },
    {
      label: "foreign origin",
      origin: "https://unrelated.example",
      fetchSite: "same-origin",
    },
    {
      label: "cross-site fetch metadata",
      origin: ORIGIN,
      fetchSite: "cross-site",
    },
    {
      label: "same-site fetch metadata",
      origin: ORIGIN,
      fetchSite: "same-site",
    },
  ])(
    "rejects withdrawal with $label",
    async ({ origin, fetchSite }) => {
      await expectForbidden(
        await POST(
          request({
            url: withdrawalUrl,
            origin,
            fetchSite,
          }),
        ),
      );
    },
  );

  it.each([
    "action=",
    "action=accept",
    "action=clear",
    "action=WITHDRAW",
    "action=withdraw&action=withdraw",
    "action=withdraw&action=accept",
  ])(
    "rejects unsupported or ambiguous action: %s",
    async (query) => {
      const response = await POST(
        request({
          url: `${ENDPOINT}?${query}`,
        }),
      );

      expect(response.status).toBe(400);

      await expect(response.json())
        .resolves.toEqual({
          ok: false,
          error: "Invalid action",
        });

      expect(
        response.headers.get("cache-control"),
      ).toBe("no-store");

      expect(
        response.headers.get("set-cookie"),
      ).toBeNull();

      expect(response.cookies.getAll())
        .toHaveLength(0);
    },
  );

  it("validates origin before processing an invalid action", async () => {
    await expectForbidden(
      await POST(
        request({
          url: `${ENDPOINT}?action=accept`,
          origin: "https://unrelated.example",
        }),
      ),
    );
  });
});

describe("Launch phase independence", () => {
  const phases = [
    { phase: "PRE_LAUNCH", launch: "true", early: "false" },
    { phase: "EARLY_ACCESS", launch: "true", early: "true" },
    { phase: "PUBLIC", launch: "false", early: "false" },
  ];

  it.each(phases)("permits cookie clearance during $phase", async ({ launch, early }) => {
    vi.stubEnv("LAUNCH_MODE", launch);
    vi.stubEnv("EARLY_ACCESS_MODE", early);

    await expectClearance(
      await POST(request({
        cookie: "vc_cookie_consent=accepted; vc_session=old-session",
      })),
    );
  });

  it.each(phases)("permits explicit withdrawal during $phase", async ({ launch, early }) => {
    vi.stubEnv("LAUNCH_MODE", launch);
    vi.stubEnv("EARLY_ACCESS_MODE", early);

    const response = await POST(request({
      url: `${ENDPOINT}?action=withdraw`,
      cookie: "vc_cookie_consent=accepted; vc_session=old-session",
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toBe("no-store");

    expect(response.cookies.get("vc_cookie_consent"))
      .toMatchObject({
        value: "rejected",
        path: "/",
      });

    for (const name of COOKIE_NAMES) {
      expect(response.cookies.get(name)).toMatchObject({
        value: "",
        httpOnly: true,
        maxAge: 0,
        expires: new Date(0),
        path: "/",
      });
    }

    expect(response.cookies.getAll()).toHaveLength(3);
  });
});


describe("Diary analytics cookie clearance", () => {
  it("expires existing diary analytics cookies", async () => {
    const response = await POST(request({
      cookie: "vc_diary_read_post123=1; vc_diary_read_post456=1",
    }));

    expect(response.status).toBe(200);

    expect(response.cookies.getAll().map((cookie) => cookie.name).sort())
      .toEqual([
        "vc_attribution",
        "vc_diary_read_post123",
        "vc_diary_read_post456",
        "vc_session",
      ]);

    for (const name of [
      "vc_diary_read_post123",
      "vc_diary_read_post456",
    ]) {
      expect(response.cookies.get(name)).toMatchObject({
        name,
        value: "",
        maxAge: 0,
        httpOnly: true,
        sameSite: "lax",
        path: "/",
      });

      expect(response.cookies.get(name)?.expires)
        .toEqual(new Date(0));
    }
  });

  it("preserves cookies outside the diary analytics namespace", async () => {
    const response = await POST(request({
      cookie: [
        "vc_diary_read_post123=1",
        "vc_diary_read_=preserve",
        "vc_diary_reader_post123=preserve",
        "vc_cookie_consent=rejected",
        "shopper_authed=opaque",
        "admin_authed=opaque",
        "brand_authed=opaque",
        "vc_country=GB",
        "vc_currency=GBP",
      ].join("; "),
    }));

    expect(response.status).toBe(200);

    expect(response.cookies.getAll().map((cookie) => cookie.name).sort())
      .toEqual([
        "vc_attribution",
        "vc_diary_read_post123",
        "vc_session",
      ]);
  });

  it("expires diary cookies during explicit withdrawal", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const url = new URL(request().url);
    url.searchParams.set("action", "withdraw");

    const response = await POST(request({
      url: url.toString(),
      cookie: "vc_cookie_consent=accepted; vc_diary_read_post123=1",
    }));

    expect(response.status).toBe(200);

    expect(response.cookies.get("vc_cookie_consent"))
      .toMatchObject({ value: "rejected" });

    expect(response.cookies.get("vc_diary_read_post123"))
      .toMatchObject({
        value: "",
        maxAge: 0,
        httpOnly: true,
        secure: true,
        path: "/",
      });
  });

  it("does not expire diary cookies for a foreign origin", async () => {
    const response = await POST(request({
      origin: "https://unrelated.example",
      cookie: "vc_diary_read_post123=1",
    }));

    expect(response.status).toBe(403);
    expect(response.cookies.getAll()).toHaveLength(0);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("does not expire diary cookies for an invalid action", async () => {
    const url = new URL(request().url);
    url.searchParams.set("action", "invalid");

    const response = await POST(request({
      url: url.toString(),
      cookie: "vc_diary_read_post123=1",
    }));

    expect(response.status).toBe(400);
    expect(response.cookies.getAll()).toHaveLength(0);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
