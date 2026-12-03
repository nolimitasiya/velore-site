import type {
  PrelaunchAcquisitionResponse,
} from "@/lib/analytics/aggregateAcquisitionReportService";

type Props = {
  acquisition?: PrelaunchAcquisitionResponse | null;
  waitlistRegistrations: number;
};

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  pinterest: "Pinterest",
  facebook: "Facebook",
  google: "Google",
  bing: "Bing",
  youtube: "YouTube",
  referral: "Other referrals",
  unknown: "Direct / unknown",
};

const NUMBER_FORMAT =
  new Intl.NumberFormat("en-GB");

function formatCount(value: number) {
  return NUMBER_FORMAT.format(value);
}

function sourceLabel(source: string) {
  return Object.prototype.hasOwnProperty.call(
    SOURCE_LABELS,
    source
  )
    ? SOURCE_LABELS[source]
    : SOURCE_LABELS.unknown;
}

function formatPeriod(
  period?: PrelaunchAcquisitionResponse["period"]
): string | null {
  if (
    !period ||
    !/^\d{4}-\d{2}-\d{2}$/.test(period.from) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(period.to)
  ) {
    return null;
  }

  const from =
    new Date(`${period.from}T00:00:00Z`);

  const endExclusive =
    new Date(`${period.to}T00:00:00Z`);

  if (
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(endExclusive.getTime()) ||
    from.toISOString().slice(0, 10) !== period.from ||
    endExclusive.toISOString().slice(0, 10) !== period.to ||
    from.getTime() >= endExclusive.getTime()
  ) {
    return null;
  }

  const endInclusive =
    new Date(endExclusive.getTime());

  endInclusive.setUTCDate(
    endInclusive.getUTCDate() - 1
  );

  const formatter = new Intl.DateTimeFormat(
    "en-GB",
    {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }
  );

  if (
    from.getTime() ===
    endInclusive.getTime()
  ) {
    return formatter.format(from);
  }

  return (
    `${formatter.format(from)} - ` +
    `${formatter.format(endInclusive)}`
  );
}

function MetricCard({
  eyebrow,
  title,
  value,
  description,
}: {
  eyebrow: string;
  title: string;
  value: string;
  description: string;
}) {
  return (
    <div className="overflow-hidden rounded-[28px] border border-black/10 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div className="border-b border-[#e8ddd4] bg-[#fdf7f4] px-5 py-4">
        <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#7B2D3E]/60">
          {eyebrow}
        </div>

        <div className="mt-0.5 text-sm font-semibold text-black">
          {title}
        </div>

        <div className="mt-0.5 text-xs text-neutral-500">
          {description}
        </div>
      </div>

      <div className="px-5 py-5">
        <div className="text-2xl font-semibold tracking-tight text-black md:text-3xl">
          {value}
        </div>
      </div>
    </div>
  );
}

export default function PrelaunchAcquisitionReport({
  acquisition,
  waitlistRegistrations,
}: Props) {
  const report =
    acquisition?.report ?? null;

  const unavailable =
    !acquisition ||
    acquisition.status === "unavailable" ||
    !report;

  const pending =
    acquisition?.collectionStatus ===
    "pending_authorisation";

  const hasHistoricalData =
    !unavailable &&
    report.totalRequests > 0;

  const period =
    formatPeriod(acquisition?.period);

  const status = unavailable
    ? "Reporting unavailable"
    : pending
    ? "Pending authorisation"
    : "Collection disabled";

  const requestValue = unavailable
    ? "Unavailable"
    : hasHistoricalData
    ? formatCount(report.totalRequests)
    : "Not collecting";

  const notice = unavailable
    ? "Aggregate traffic statistics could not be retrieved. This does not mean that no traffic was received."
    : pending
    ? "Aggregate traffic collection is awaiting privacy authorisation. New requests are not being counted."
    : "Aggregate traffic collection is currently disabled. New requests are not being counted.";

  return (
    <section
      aria-labelledby="prelaunch-acquisition-heading"
      className="space-y-4"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#7B2D3E]/60">
            Pre-launch reporting
          </div>

          <h2
            id="prelaunch-acquisition-heading"
            className="mt-1 text-lg font-semibold tracking-tight text-black"
          >
            Pre-launch acquisition
          </h2>

          <p className="mt-1 max-w-3xl text-xs leading-5 text-neutral-500">
            Aggregate traffic to the homepage and brand
            application landing page, alongside independent
            waitlist registration totals.
          </p>

          {period && (
            <p className="mt-2 text-xs text-neutral-500">
              Traffic reporting period: {period} (London)
            </p>
          )}
        </div>

        <span className="inline-flex w-fit rounded-full border border-[#e8ddd4] bg-[#fdf7f4] px-3 py-1.5 text-xs font-medium text-[#7B2D3E]">
          {status}
        </span>
      </div>

      <div className="rounded-2xl border border-[#e8ddd4] bg-[#fdf7f4] px-4 py-3 text-xs leading-5 text-neutral-700">
        {notice}
        {hasHistoricalData && (
          <p className="mt-1">
            Previously recorded aggregate requests are
            shown below.
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <MetricCard
          eyebrow="Traffic"
          title="Total landing requests"
          value={requestValue}
          description="Qualifying requests, not unique visitors or sessions"
        />

        <MetricCard
          eyebrow="Consumer"
          title="Waitlist registrations"
          value={formatCount(waitlistRegistrations)}
          description="Existing business total for the selected legacy reporting period"
        />
      </div>

      <div className="overflow-hidden rounded-[28px] border border-black/10 bg-white">
        <div className="border-b border-[#e8ddd4] bg-[#fdf7f4] px-6 py-5">
          <h3 className="text-sm font-semibold text-black">
            Traffic sources
          </h3>

          <p className="mt-1 text-xs leading-5 text-neutral-500">
            Source-level request counts without individual
            subscriber attribution.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-sm">
            <thead>
              <tr className="border-b border-black/5 text-left text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-400">
                <th scope="col" className="px-5 py-4">
                  Source
                </th>
                <th scope="col" className="px-5 py-4 text-right">
                  Requests
                </th>
                <th scope="col" className="px-5 py-4 text-right">
                  Traffic share
                </th>
              </tr>
            </thead>

            <tbody>
              {!unavailable &&
                report.sources.map((row) => (
                  <tr
                    key={row.source}
                    className="border-b border-black/5 last:border-0 hover:bg-black/[0.015]"
                  >
                    <td className="px-5 py-4 font-medium text-neutral-900">
                      {sourceLabel(row.source)}
                    </td>

                    <td className="px-5 py-4 text-right tabular-nums text-neutral-700">
                      {formatCount(row.requests)}
                    </td>

                    <td className="px-5 py-4 text-right tabular-nums text-neutral-700">
                      {row.percentage.toFixed(1)}%
                    </td>
                  </tr>
                ))}

              {(!hasHistoricalData || unavailable) && (
                <tr>
                  <td
                    colSpan={3}
                    className="px-5 py-10 text-center text-sm text-neutral-500"
                  >
                    {unavailable
                      ? "Traffic statistics unavailable."
                      : "No recorded aggregate traffic for this period. Collection is not active."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs leading-5 text-neutral-500">
        Landing requests and waitlist registrations are
        independent measures. They are not linked to
        individual people or used to calculate conversion
        rates. Repeat requests may be counted. Traffic uses
        London calendar dates; existing registration and
        session reporting retain their original date
        calculations.
      </p>
    </section>
  );
}
