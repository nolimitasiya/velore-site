import "server-only";

import { prisma } from "@/lib/prisma";

import {
  buildAggregateAcquisitionReport,
  type AggregateAcquisitionReport,
} from "./aggregateAcquisitionReporting";

import {
  getAggregateReportingDate,
} from "./aggregateAcquisitionPersistence";

type ReportingRange =
  "today" | "7d" | "30d" | "custom";

type CollectionStatus =
  "disabled" | "pending_authorisation";

type ReportPeriod = {
  from: Date;
  to: Date;
};

export type PrelaunchAcquisitionResponse = {
  status: CollectionStatus | "unavailable";
  collectionStatus: CollectionStatus;
  timezone: "Europe/London";
  period: {
    from: string;
    to: string;
  };
  report: AggregateAcquisitionReport | null;
};

function addCalendarDays(
  date: Date,
  days: number
): Date {
  const result = new Date(date.getTime());

  result.setUTCDate(
    result.getUTCDate() + days
  );

  return result;
}

function parseCalendarDate(
  value: string | null
): Date | null {
  if (
    !value ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return null;
  }

  const date =
    new Date(`${value}T00:00:00.000Z`);

  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
}

/*
 * Aggregate buckets are PostgreSQL DATE values.
 *
 * Represent London calendar labels using UTC
 * midnight dates, not elapsed 24-hour intervals
 * from a local timestamp.
 */
export function resolveAggregateReportPeriod(
  range: ReportingRange,
  params: Pick<URLSearchParams, "get">,
  now: Date = new Date()
): ReportPeriod {
  const today =
    getAggregateReportingDate(now);

  const tomorrow =
    addCalendarDays(today, 1);

  if (range === "today") {
    return {
      from: today,
      to: tomorrow,
    };
  }

  if (range === "7d") {
    return {
      from: addCalendarDays(today, -6),
      to: tomorrow,
    };
  }

  if (range === "custom") {
    const rawFrom = params.get("from");
    const rawTo = params.get("to");

    const parsedFrom =
      parseCalendarDate(rawFrom);

    const parsedTo =
      parseCalendarDate(rawTo);

    if (
      (rawFrom && !parsedFrom) ||
      (rawTo && !parsedTo)
    ) {
      throw new RangeError(
        "Invalid aggregate reporting date"
      );
    }

    const from =
      parsedFrom ??
      addCalendarDays(today, -29);

    const to =
      parsedTo
        ? addCalendarDays(parsedTo, 1)
        : tomorrow;

    if (from.getTime() >= to.getTime()) {
      throw new RangeError(
        "Invalid aggregate reporting period"
      );
    }

    return { from, to };
  }

  return {
    from: addCalendarDays(today, -29),
    to: tomorrow,
  };
}

/*
 * Collection is not legally authorised yet.
 *
 * This status must not become active merely
 * because a configuration flag is enabled.
 *
 * A future approved activation must update
 * this status alongside the trusted policy.
 */
function getCollectionStatus(): CollectionStatus {
  return process.env.AGGREGATE_ACQUISITION_ENABLED ===
    "true"
      ? "pending_authorisation"
      : "disabled";
}

export async function loadPrelaunchAcquisitionReport(
  range: ReportingRange,
  params: Pick<URLSearchParams, "get">,
  now: Date = new Date()
): Promise<PrelaunchAcquisitionResponse> {
  const collectionStatus =
    getCollectionStatus();

  const response: PrelaunchAcquisitionResponse = {
    status: collectionStatus,
    collectionStatus,
    timezone: "Europe/London",
    period: {
      from: "",
      to: "",
    },
    report: null,
  };

  try {
    const { from, to } =
      resolveAggregateReportPeriod(
        range,
        params,
        now
      );

    response.period = {
      from: from.toISOString().slice(0, 10),
      to: to.toISOString().slice(0, 10),
    };

    /*
     * Report only the approved traffic-source
     * aggregate scope.
     *
     * Never query subscriber identities,
     * sessions, campaign dimensions or raw
     * referral metadata.
     */
    const groups =
      await prisma.acquisitionDailyAggregate.groupBy({
        by: ["source"],
        where: {
          date: {
            gte: from,
            lt: to,
          },
          medium: "",
          campaign: "",
          content: "",
          term: "",
          landingPath: "",
        },
        _sum: {
          requestCount: true,
        },
      });

    response.report =
      buildAggregateAcquisitionReport(
        groups.map((group) => ({
          source: group.source,
          requestCount:
            group._sum.requestCount ??
            BigInt(0),
        }))
      );

    return response;
  } catch {
    /*
     * Aggregate reporting must not break
     * existing session-based acquisition.
     *
     * Do not disguise a failed query as
     * successful zero traffic.
     */
    return {
      ...response,
      status: "unavailable",
      report: null,
    };
  }
}
