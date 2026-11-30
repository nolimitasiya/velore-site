import { Suspense } from "react";
import LiveHome from "@/components/LiveHome";
import { redirect } from "next/navigation";
import { resolveLaunchAccess } from "@/lib/launch/resolveLaunchAccess";

export default async function Page() {
  const access = await resolveLaunchAccess();

  if (!access.allowed) {
    redirect("/?locked=1");
  }

  return (
    <Suspense fallback={null}>
      <LiveHome />
    </Suspense>
  );
}