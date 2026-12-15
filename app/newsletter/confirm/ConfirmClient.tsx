"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import SubscriptionPageLayout, {
  primaryButtonClass,
  secondaryButtonClass,
} from "../SubscriptionPageLayout";

type Status =
  | "ok"
  | "invalid"
  | "missing"
  | "marketing-preferences"
  | "error";

export default function ConfirmClient() {
  const sp = useSearchParams();

  const raw = sp.get("status");

  const status: Status =
    raw === "success" || raw === "ok"
      ? "ok"
      : raw === "invalid" ||
          raw === "missing" ||
          raw === "marketing-preferences" ||
          raw === "error"
        ? raw
        : "missing";

  const copy: Record<
    Status,
    { title: string; body: string }
  > = {
    ok: {
      title: "Subscription confirmed",
      body: "Welcome to the Veilora Club newsletter. You'll receive carefully curated modest fashion inspiration, emerging brands, collections and updates from our community.",
    },
    invalid: {
      title: "Link expired or already used",
      body: "This confirmation link has already been used or is no longer valid. If you haven't subscribed, you can request a new confirmation email.",
    },
    missing: {
      title: "Missing confirmation link",
      body: "Please open the confirmation link from your email, or subscribe again to request a new one.",
    },
    "marketing-preferences": {
      title: "Subscription not confirmed",
      body: "Your current marketing preferences prevent this newsletter subscription from being confirmed. You can review your marketing preferences in your Veilora Club account.",
    },
    error: {
      title: "Temporarily unavailable",
      body: "We couldn't complete your subscription confirmation. Please try again using the original link from your email.",
    },
  };

  return (
    <SubscriptionPageLayout
      title={copy[status].title}
      description={copy[status].body}
    >
      <div className="flex flex-wrap justify-center gap-3">
        {status === "marketing-preferences" && (
          <Link
            href="/account/profile"
            className={primaryButtonClass}
          >
            Review my preferences
          </Link>
        )}

        <Link
          href="/"
          className={
            status === "marketing-preferences"
              ? secondaryButtonClass
              : primaryButtonClass
          }
        >
          Back home
        </Link>

        <Link
          href="/search"
          className={secondaryButtonClass}
        >
          Browse
        </Link>
      </div>
    </SubscriptionPageLayout>
  );
}
