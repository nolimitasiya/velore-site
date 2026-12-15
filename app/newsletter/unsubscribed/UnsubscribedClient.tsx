"use client";

import { useSearchParams, useRouter } from "next/navigation";

import SubscriptionPageLayout, {
  primaryButtonClass,
} from "../SubscriptionPageLayout";

export default function UnsubscribedClient() {
  const sp = useSearchParams();
  const router = useRouter();
  const status = sp.get("status");

  const copy =
    status === "ok"
      ? {
          title: "You've been unsubscribed",
          message:
            "You will no longer receive the Veilora Club newsletter. Thank you for being part of our community. You're always welcome to subscribe again.",
        }
      : status === "missing"
        ? {
            title: "Unsubscribe link is missing",
            message:
              "Please use the unsubscribe link from your Veilora Club newsletter email.",
          }
        : status === "invalid"
          ? {
              title: "Unsubscribe link is invalid",
              message:
                "This unsubscribe link is invalid or no longer available. Please use the link from your most recent newsletter email.",
            }
          : status === "already-unsubscribed"
            ? {
                title: "You're already unsubscribed",
                message:
                  "Your newsletter subscription is already inactive. No further action is required.",
              }
            : {
                title: "Unable to confirm your request",
                message:
                  "We couldn't confirm the result of your unsubscribe request. Please use the original link from your email.",
              };

  return (
    <SubscriptionPageLayout
      title={copy.title}
      description={copy.message}
    >
      <button
        type="button"
        onClick={() => router.push("/")}
        className={primaryButtonClass}
      >
        Back to home
      </button>
    </SubscriptionPageLayout>
  );
}
