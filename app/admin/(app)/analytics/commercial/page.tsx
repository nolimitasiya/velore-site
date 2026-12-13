import { notFound } from "next/navigation";

import AdminDemoAnalyticsSection from "@/components/analytics/AdminDemoAnalyticsSection";

export default async function DemoSectionPage({
  searchParams,
}: {
  searchParams: Promise<{
    mode?: string;
    dashboard?: string;
    range?: string;
    from?: string;
    to?: string;
    country?: string;
    source?: string;
  }>;
}) {
  const params = await searchParams;

  if (params.mode !== "demo") {
    notFound();
  }

  return (
    <AdminDemoAnalyticsSection
      section="commercial"
      params={params}
      livePath="/admin/analytics/commercial"
      demoOnly
    />
  );
}
