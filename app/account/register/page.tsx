import { Suspense } from "react";
import { redirect } from "next/navigation";
import { resolveLaunchPhase } from "@/lib/launch/accessPolicy";
import RegisterClient from "./RegisterClient";

export const dynamic = "force-dynamic";

export default function AccountRegisterPage() {
  const phase = resolveLaunchPhase({
    LAUNCH_MODE: process.env.LAUNCH_MODE,
    EARLY_ACCESS_MODE: process.env.EARLY_ACCESS_MODE,
  });

  if (phase === "PRE_LAUNCH") {
    redirect("/?locked=1");
  }

  return (
    <Suspense fallback={<div className="max-w-md mx-auto p-6" />}>
      <RegisterClient invitationRequired={phase === "EARLY_ACCESS"} />
    </Suspense>
  );
}
