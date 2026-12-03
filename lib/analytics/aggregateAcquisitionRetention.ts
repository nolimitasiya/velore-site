import "server-only";

import {
  getAggregateReportingDate,
} from "./aggregateAcquisitionPersistence";

export const AGGREGATE_RETENTION_MONTHS = 12;

export type AggregateRetentionMode =
  "preview" | "delete";

export type AggregateRetentionResult =
  | {
      status: "disabled" | "not_authorised";
      cutoff: null;
      affectedRecords: 0;
    }
  | {
      status: "previewed" | "deleted";
      cutoff: string;
      affectedRecords: number;
    }
  | {
      status: "failed";
      cutoff: string | null;
      affectedRecords: null;
    };

export type AggregateRetentionAuthorisation = {
  readonly previewPermitted: boolean;
  readonly deletionPermitted: boolean;
};

/*
 * PostgreSQL aggregate dates represent London
 * calendar labels using UTC midnight.
 *
 * Subtract calendar months rather than a fixed
 * number of milliseconds or 365 days.
 *
 * Clamp leap-day and month-end boundaries to
 * the last valid day of the destination month.
 */
export function getAggregateRetentionCutoff(
  now: Date = new Date()
): Date {
  if (!Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid retention date");
  }

  const today =
    getAggregateReportingDate(now);

  const cutoff =
    new Date(today.getTime());

  const day = cutoff.getUTCDate();

  cutoff.setUTCDate(1);

  cutoff.setUTCMonth(
    cutoff.getUTCMonth() -
      AGGREGATE_RETENTION_MONTHS
  );

  const lastDay =
    new Date(cutoff.getTime());

  lastDay.setUTCMonth(
    lastDay.getUTCMonth() + 1
  );

  lastDay.setUTCDate(0);

  cutoff.setUTCDate(
    Math.min(day, lastDay.getUTCDate())
  );

  return cutoff;
}

/*
 * This service does not authenticate callers.
 * Authorisation must come from a trusted
 * server-side caller.
 *
 * No HTTP endpoint or scheduled invocation
 * is introduced by this module.
 */
export async function enforceAggregateRetention(
  mode: AggregateRetentionMode,
  authorisation: AggregateRetentionAuthorisation,
  now: Date = new Date()
): Promise<AggregateRetentionResult> {
  let cutoffLabel: string | null = null;

  try {
    if (
      mode !== "preview" &&
      mode !== "delete"
    ) {
      return {
        status: "not_authorised",
        cutoff: null,
        affectedRecords: 0,
      };
    }

    if (
      mode === "delete" &&
      process.env.AGGREGATE_ACQUISITION_RETENTION_ENABLED
        !== "true"
    ) {
      return {
        status: "disabled",
        cutoff: null,
        affectedRecords: 0,
      };
    }

    const permitted =
      mode === "preview"
        ? authorisation?.previewPermitted === true
        : authorisation?.deletionPermitted === true;

    if (!permitted) {
      return {
        status: "not_authorised",
        cutoff: null,
        affectedRecords: 0,
      };
    }

    const cutoff =
      getAggregateRetentionCutoff(now);

    cutoffLabel =
      cutoff.toISOString().slice(0, 10);

    /*
     * Import the database client only after
     * the mode and authorisation checks.
     */
    const { prisma } =
      await import("@/lib/prisma");

    const where = {
      date: {
        lt: cutoff,
      },
    };

    if (mode === "preview") {
      const affectedRecords =
        await prisma.acquisitionDailyAggregate.count({
          where,
        });

      return {
        status: "previewed",
        cutoff: cutoffLabel,
        affectedRecords,
      };
    }

    /*
     * Scope is deliberately restricted to
     * AcquisitionDailyAggregate.
     *
     * No subscriber, session, shopper or
     * commercial records are touched.
     */
    const result =
      await prisma.acquisitionDailyAggregate.deleteMany({
        where,
      });

    return {
      status: "deleted",
      cutoff: cutoffLabel,
      affectedRecords: result.count,
    };
  } catch {
    /*
     * Never report a failed database operation
     * as a successful zero-record deletion.
     *
     * A failed result does not prove that an
     * operation was never committed.
     */
    return {
      status: "failed",
      cutoff: cutoffLabel,
      affectedRecords: null,
    };
  }
}
