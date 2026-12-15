import { Suspense } from "react";
import UnsubscribeClient from "./UnsubscribeClient";
import SubscriptionPageLayout from "../SubscriptionPageLayout";

export default function Page() {
  return (
    <Suspense
      fallback={
        <SubscriptionPageLayout
          title="Loading your preferences"
          description="Please wait a moment."
        />
      }
    >
      <UnsubscribeClient />
    </Suspense>
  );
}
