import {
  type AggregateAcquisitionInput,
} from "./aggregateAcquisition";
import { resolveTrafficSourceOnlyAcquisition } from "./aggregateAcquisitionScope";

/*
 * Share lazy database-module initialisation across
 * simultaneous qualifying requests.
 *
 * Failed initialisation may be attempted again by
 * a subsequent request. Database writes themselves
 * are not retried.
 */
let prismaModulePromise:
  Promise<typeof import("@/lib/prisma")> | undefined;

function loadPrismaModule() {
  if (!prismaModulePromise) {
    prismaModulePromise = import("@/lib/prisma")
      .catch((error: unknown) => {
        prismaModulePromise = undefined;
        throw error;
      });
  }

  return prismaModulePromise;
}

export type AggregateCollectionResult =
  | "disabled"
  | "not_authorised"
  | "excluded"
  | "recorded"
  | "failed";

/*
 * Explicit authorisation boundary.
 *
 * The production request adapter must establish
 * collection eligibility and honour objections.
 * No request adapter is installed by this module.
 */
export type AggregateCollectionAuthorisation = Readonly<{
  collectionPermitted: boolean;
}>;

export function getAggregateReportingDate(
  now: Date
): Date {
  if (!Number.isFinite(now.getTime())) {
    throw new Error("Invalid aggregate reporting date");
  }

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = Number(
    parts.find((part) => part.type === "year")?.value
  );

  const month = Number(
    parts.find((part) => part.type === "month")?.value
  );

  const day = Number(
    parts.find((part) => part.type === "day")?.value
  );

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    throw new Error("Unable to resolve reporting date");
  }

  /*
   * Represent the London calendar date as a
   * UTC midnight value for PostgreSQL DATE.
   */
  return new Date(
    Date.UTC(year, month - 1, day)
  );
}

export async function recordAggregateAcquisition(
  input: AggregateAcquisitionInput,
  authorisation: AggregateCollectionAuthorisation,
  now: Date = new Date()
): Promise<AggregateCollectionResult> {
  if (
    process.env.AGGREGATE_ACQUISITION_ENABLED !== "true"
  ) {
    return "disabled";
  }

  if (
    authorisation.collectionPermitted !== true
  ) {
    return "not_authorised";
  }

  if (input.objectionRecorded === true) {
    return "excluded";
  }

  try {
    /*
     * Classify again at the persistence boundary.
     * Never accept arbitrary caller-supplied
     * acquisition dimensions.
     *
     * No production campaign combinations
     * are enabled at this stage.
     */
    const dimensions =
      resolveTrafficSourceOnlyAcquisition(input);

    if (!dimensions) {
      return "excluded";
    }

    const date =
      getAggregateReportingDate(now);

    /*
     * Import only after all collection safeguards
     * have passed.
     */
    const { prisma } = await loadPrismaModule();

    /*
     * PostgreSQL performs the increment atomically.
     * All values are parameterised.
     *
     * No AnalyticsSession, AnalyticsEvent,
     * shopper or subscriber record is created.
     */
    const affected = await prisma.$executeRaw`
      INSERT INTO public."AcquisitionDailyAggregate" (
        "date",
        "source",
        "medium",
        "campaign",
        "content",
        "term",
        "landingPath",
        "requestCount"
      )
      VALUES (
        ${date.toISOString().slice(0, 10)}::date,
        ${dimensions.source},
        ${dimensions.medium},
        ${dimensions.campaign},
        ${dimensions.content},
        ${dimensions.term},
        ${dimensions.landingPath},
        1
      )
      ON CONFLICT (
        "date",
        "source",
        "medium",
        "campaign",
        "content",
        "term",
        "landingPath"
      )
      DO UPDATE SET
        "requestCount" =
          "AcquisitionDailyAggregate"."requestCount" + 1
    `;

    return affected === 1
      ? "recorded"
      : "failed";
  } catch {
    /*
     * Do not log raw request data or retry
     * an uncertain database operation.
     */
    return "failed";
  }
}
