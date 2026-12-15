import { Suspense } from "react";
import UnsubscribedClient from "./UnsubscribedClient";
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
      <UnsubscribedClient />
    </Suspense>
  );
}
