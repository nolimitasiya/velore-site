import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  isTrustedInternalRequest,
  isSyntheticInternalRequest,
} from "./internalRequest";

const LOAD_SECRET = "synthetic-test-only-load-secret";
const HEALTH_SECRET = "synthetic-test-only-health-secret";

function request(headers: Record<string, string> = {}) {
  return new Request("https://example.invalid/api/events/session", {
    headers,
  });
}

describe("trusted synthetic internal requests", () => {
  beforeEach(() => {
    vi.stubEnv("LOAD_TEST_HEADER_SECRET", LOAD_SECRET);
    vi.stubEnv("PLATFORM_HEALTH_HEADER_SECRET", HEALTH_SECRET);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does not classify ordinary requests as synthetic", () => {
    const req = request();

    expect(isTrustedInternalRequest(req, "LOAD_TEST")).toBe(false);
    expect(isTrustedInternalRequest(req, "PLATFORM_HEALTH")).toBe(false);
    expect(isSyntheticInternalRequest(req)).toBe(false);
  });

  it.each([
    {
      type: "LOAD_TEST",
      header: "x-veilora-load-test",
      secret: LOAD_SECRET,
      env: "LOAD_TEST_HEADER_SECRET",
    },
    {
      type: "PLATFORM_HEALTH",
      header: "x-veilora-health-check",
      secret: HEALTH_SECRET,
      env: "PLATFORM_HEALTH_HEADER_SECRET",
    },
  ] as const)("validates the $type trust boundary", ({
    type,
    header,
    secret,
  }) => {
    const req = request({ [header]: secret });

    expect(isTrustedInternalRequest(req, type)).toBe(true);
    expect(isSyntheticInternalRequest(req)).toBe(true);
  });

  it.each([
    {
      type: "LOAD_TEST",
      header: "x-veilora-load-test",
      secret: LOAD_SECRET,
      env: "LOAD_TEST_HEADER_SECRET",
    },
    {
      type: "PLATFORM_HEALTH",
      header: "x-veilora-health-check",
      secret: HEALTH_SECRET,
      env: "PLATFORM_HEALTH_HEADER_SECRET",
    },
  ] as const)("rejects incorrect secrets for $type", ({
    type,
    header,
  }) => {
    const req = request({ [header]: "incorrect-secret" });

    expect(isTrustedInternalRequest(req, type)).toBe(false);
    expect(isSyntheticInternalRequest(req)).toBe(false);
  });

  it.each([
    {
      type: "LOAD_TEST",
      header: "x-veilora-load-test",
      secret: LOAD_SECRET,
      env: "LOAD_TEST_HEADER_SECRET",
    },
    {
      type: "PLATFORM_HEALTH",
      header: "x-veilora-health-check",
      secret: HEALTH_SECRET,
      env: "PLATFORM_HEALTH_HEADER_SECRET",
    },
  ] as const)("rejects $type when its secret is not configured", ({
    type,
    header,
    secret,
    env,
  }) => {
    vi.stubEnv(env, undefined);

    const req = request({ [header]: secret });

    expect(isTrustedInternalRequest(req, type)).toBe(false);
    expect(isSyntheticInternalRequest(req)).toBe(false);
  });

  it.each([
    {
      type: "LOAD_TEST",
      header: "x-veilora-load-test",
      env: "LOAD_TEST_HEADER_SECRET",
    },
    {
      type: "PLATFORM_HEALTH",
      header: "x-veilora-health-check",
      env: "PLATFORM_HEALTH_HEADER_SECRET",
    },
  ] as const)("rejects an empty configured secret for $type", ({
    type,
    header,
    env,
  }) => {
    vi.stubEnv(env, "");

    const req = request({ [header]: "arbitrary-value" });

    expect(isTrustedInternalRequest(req, type)).toBe(false);
    expect(isSyntheticInternalRequest(req)).toBe(false);
  });

  it("does not trust the load-test secret in the health header", () => {
    const req = request({
      "x-veilora-health-check": LOAD_SECRET,
    });

    expect(isSyntheticInternalRequest(req)).toBe(false);
  });

  it("does not trust the health secret in the load-test header", () => {
    const req = request({
      "x-veilora-load-test": HEALTH_SECRET,
    });

    expect(isSyntheticInternalRequest(req)).toBe(false);
  });

  it("recognises requests with both trusted headers", () => {
    const req = request({
      "x-veilora-load-test": LOAD_SECRET,
      "x-veilora-health-check": HEALTH_SECRET,
    });

    expect(isTrustedInternalRequest(req, "LOAD_TEST")).toBe(true);
    expect(isTrustedInternalRequest(req, "PLATFORM_HEALTH")).toBe(true);
    expect(isSyntheticInternalRequest(req)).toBe(true);
  });

  it("recognises a trusted load test despite an invalid health header", () => {
    const req = request({
      "x-veilora-load-test": LOAD_SECRET,
      "x-veilora-health-check": "incorrect-secret",
    });

    expect(isTrustedInternalRequest(req, "LOAD_TEST")).toBe(true);
    expect(isTrustedInternalRequest(req, "PLATFORM_HEALTH")).toBe(false);
    expect(isSyntheticInternalRequest(req)).toBe(true);
  });

  it("recognises a trusted health request despite an invalid load header", () => {
    const req = request({
      "x-veilora-load-test": "incorrect-secret",
      "x-veilora-health-check": HEALTH_SECRET,
    });

    expect(isTrustedInternalRequest(req, "LOAD_TEST")).toBe(false);
    expect(isTrustedInternalRequest(req, "PLATFORM_HEALTH")).toBe(true);
    expect(isSyntheticInternalRequest(req)).toBe(true);
  });

  it("rejects requests containing two invalid internal headers", () => {
    const req = request({
      "x-veilora-load-test": "incorrect-load-secret",
      "x-veilora-health-check": "incorrect-health-secret",
    });

    expect(isSyntheticInternalRequest(req)).toBe(false);
  });

  it("rejects a combined duplicate load-test header value", () => {
    const req = request({
      "x-veilora-load-test": `${LOAD_SECRET}, ${LOAD_SECRET}`,
    });

    expect(isSyntheticInternalRequest(req)).toBe(false);
  });

  it("rejects a combined duplicate health-check header value", () => {
    const req = request({
      "x-veilora-health-check": `${HEALTH_SECRET}, ${HEALTH_SECRET}`,
    });

    expect(isSyntheticInternalRequest(req)).toBe(false);
  });

  it("does not trust a synthetic marker in the URL", () => {
    const req = new Request(
      "https://example.invalid/api/events/session?internal=true&load_test=true",
    );

    expect(isSyntheticInternalRequest(req)).toBe(false);
  });
});
