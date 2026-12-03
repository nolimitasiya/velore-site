/**
 * Aggregate acquisition classification only.
 *
 * This module does not access browser storage,
 * create sessions, persist records or authorise
 * collection.
 *
 * Collection must be independently authorised
 * before invoking the persistence layer.
 */

export const AGGREGATE_SOURCES = [
  "instagram",
  "tiktok",
  "linkedin",
  "pinterest",
  "facebook",
  "google",
  "bing",
  "youtube",
  "referral",
  "unknown",
] as const;

export type AggregateSource =
  (typeof AGGREGATE_SOURCES)[number];

export const AGGREGATE_MEDIUMS = [
  "social",
  "organic_social",
  "organic_search",
  "referral",
  "email",
  "unknown",
] as const;

export type AggregateMedium =
  (typeof AGGREGATE_MEDIUMS)[number];

export type ApprovedAggregateCampaign = Readonly<{
  source: AggregateSource;
  medium: AggregateMedium;
  campaign: string;
  content: string;
  term: string;
}>;

export type AggregateAcquisitionInput = Readonly<{
  method: string;
  pathname: string;
  referrer?: string | null;
  userAgent?: string | null;
  purpose?: string | null;
  secPurpose?: string | null;
  nextRouterPrefetch?: string | null;
  middlewarePrefetch?: string | null;
  rsc?: string | null;
  secFetchMode?: string | null;
  secFetchDest?: string | null;
  accept?: string | null;

  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;

  objectionRecorded?: boolean;
}>;

export type AggregateAcquisitionDimensions = Readonly<{
  source: AggregateSource;
  medium: AggregateMedium;
  campaign: string;
  content: string;
  term: string;
  landingPath: string;
}>;

/*
 * Explicitly bounded public landing routes.
 * Account, invitation, verification, token-bearing
 * routes and arbitrary paths are not included.
 */
const ALLOWED_LANDING_PATHS = new Set([
  "/",
  "/b",
  "/brand-apply",
  "/brands/apply",
]);

const SOCIAL_HOSTS: ReadonlyArray<
  readonly [string, AggregateSource]
> = [
  ["instagram.com", "instagram"],
  ["tiktok.com", "tiktok"],
  ["linkedin.com", "linkedin"],
  ["lnkd.in", "linkedin"],
  ["pinterest.com", "pinterest"],
  ["pinterest.co.uk", "pinterest"],
  ["pin.it", "pinterest"],
  ["facebook.com", "facebook"],
  ["fb.com", "facebook"],
  ["youtube.com", "youtube"],
  ["youtu.be", "youtube"],
];

const GOOGLE_HOSTS = [
  "google.com",
  "google.co.uk",
  "google.fr",
  "google.ch",
  "google.de",
  "google.ca",
  "google.com.au",
  "google.ae",
] as const;

/*
 * No production campaign combinations are
 * authorised by default.
 */
export const APPROVED_AGGREGATE_CAMPAIGNS:
  readonly ApprovedAggregateCampaign[] = [];

function matchesDomain(
  hostname: string,
  domain: string
): boolean {
  return (
    hostname === domain ||
    hostname.endsWith(`.${domain}`)
  );
}

function parseReferrer(
  value: string | null | undefined
): URL | null {
  if (!value || value.length > 4096) {
    return null;
  }

  try {
    const url = new URL(value);

    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      !url.hostname
    ) {
      return null;
    }

    return url;
  } catch {
    return null;
  }
}

function isInternalHost(hostname: string): boolean {
  return (
    matchesDomain(hostname, "veiloraclub.com") ||
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]"
  );
}

function isKnownAutomation(
  userAgent: string | null | undefined
): boolean {
  if (!userAgent || userAgent.length > 2048) {
    return true;
  }

  return (
    /bot|crawler|spider|slurp|headless|curl|wget|python-requests|facebookexternalhit|facebookcatalog|preview|uptime|monitoring|postman|playwright|puppeteer|selenium/i
      .test(userAgent)
  );
}

function isPrefetch(
  input: AggregateAcquisitionInput
): boolean {
  return (
    /prefetch|prerender|preview/i.test(
      `${input.purpose ?? ""} ${input.secPurpose ?? ""}`
    ) ||
    Boolean(input.nextRouterPrefetch) ||
    Boolean(input.middlewarePrefetch) ||
    Boolean(input.rsc)
  );
}

function isDocumentRequest(
  input: AggregateAcquisitionInput
): boolean {
  if (
    input.secFetchMode &&
    input.secFetchMode !== "navigate"
  ) {
    return false;
  }

  if (
    input.secFetchDest &&
    input.secFetchDest !== "document"
  ) {
    return false;
  }

  if (
    !input.accept ||
    !input.accept
      .toLowerCase()
      .includes("text/html")
  ) {
    return false;
  }

  return true;
}

function campaignLabel(
  value: string | null | undefined
): string | null {
  if (!value) {
    return "";
  }

  if (value.length > 128) {
    return null;
  }

  const normalised =
    value.trim().toLowerCase();

  if (
    !/^[a-z0-9][a-z0-9_-]*$/
      .test(normalised)
  ) {
    return null;
  }

  return normalised;
}

function matchApprovedCampaign(
  input: AggregateAcquisitionInput,
  approved: readonly ApprovedAggregateCampaign[]
): ApprovedAggregateCampaign | null {
  const source = campaignLabel(input.utmSource);
  const medium = campaignLabel(input.utmMedium);
  const campaign = campaignLabel(input.utmCampaign);
  const content = campaignLabel(input.utmContent);
  const term = campaignLabel(input.utmTerm);

  if (
    !source ||
    !medium ||
    !campaign ||
    content === null ||
    term === null
  ) {
    return null;
  }

  const match = approved.find(
    (item) =>
      item.source === source &&
      item.medium === medium &&
      item.campaign === campaign &&
      item.content === content &&
      item.term === term
  );

  if (!match) {
    return null;
  }

  /*
   * Validate the approved configuration itself.
   * An allowlist match is not legal authorisation.
   */
  if (
    !AGGREGATE_SOURCES.includes(match.source) ||
    !AGGREGATE_MEDIUMS.includes(match.medium) ||
    campaignLabel(match.campaign) !== match.campaign ||
    campaignLabel(match.content) !== match.content ||
    campaignLabel(match.term) !== match.term
  ) {
    return null;
  }

  return match;
}

function classifyHost(
  hostname: string | null
): {
  source: AggregateSource;
  medium: AggregateMedium;
} {
  if (!hostname) {
    return {
      source: "unknown",
      medium: "unknown",
    };
  }

  for (const [domain, source] of SOCIAL_HOSTS) {
    if (matchesDomain(hostname, domain)) {
      return {
        source,
        medium: "social",
      };
    }
  }

  if (
    GOOGLE_HOSTS.some(
      (domain) => matchesDomain(hostname, domain)
    )
  ) {
    return {
      source: "google",
      medium: "organic_search",
    };
  }

  if (matchesDomain(hostname, "bing.com")) {
    return {
      source: "bing",
      medium: "organic_search",
    };
  }

  /*
   * Never persist arbitrary referrer hostnames,
   * paths, query parameters or fragments.
   */
  return {
    source: "referral",
    medium: "referral",
  };
}

export function classifyAggregateAcquisition(
  input: AggregateAcquisitionInput,
  approved: readonly ApprovedAggregateCampaign[] =
    APPROVED_AGGREGATE_CAMPAIGNS
): AggregateAcquisitionDimensions | null {
  if (
    input.method !== "GET" ||
    input.objectionRecorded === true ||
    !ALLOWED_LANDING_PATHS.has(input.pathname) ||
    isKnownAutomation(input.userAgent) ||
    isPrefetch(input) ||
    !isDocumentRequest(input)
  ) {
    return null;
  }

  const referrer = parseReferrer(input.referrer);

  const hostname =
    referrer?.hostname.toLowerCase()
      .replace(/\.$/, "") ?? null;

  if (
    hostname &&
    isInternalHost(hostname)
  ) {
    return null;
  }

  const approvedCampaign =
    matchApprovedCampaign(input, approved);

  if (approvedCampaign) {
    return {
      source: approvedCampaign.source,
      medium: approvedCampaign.medium,
      campaign: approvedCampaign.campaign,
      content: approvedCampaign.content,
      term: approvedCampaign.term,
      landingPath: input.pathname,
    };
  }

  const classified = classifyHost(hostname);

  return {
    ...classified,
    campaign: "",
    content: "",
    term: "",
    landingPath: input.pathname,
  };
}
