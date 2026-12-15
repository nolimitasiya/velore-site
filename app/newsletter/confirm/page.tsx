import { Suspense } from "react";
import ConfirmClient from "./ConfirmClient";
import SubscriptionPageLayout from "../SubscriptionPageLayout";

export default function Page() {
  return (
    <Suspense
      fallback={
        <SubscriptionPageLayout
          title="Confirming your subscription"
          description="Please wait a moment."
        />
      }
    >
      <ConfirmClient />
    </Suspense>
  );
}
