import {
  DEMO_WARNING,
} from "@/lib/analytics/demo/configuration";

export default function DemoAnalyticsBanner() {
  return (
    <aside
      aria-label="Simulated analytics notice"
      className="rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-amber-950"
    >
      <p className="text-sm font-medium leading-6">
        {DEMO_WARNING}
      </p>
    </aside>
  );
}
