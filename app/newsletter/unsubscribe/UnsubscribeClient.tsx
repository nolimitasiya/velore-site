"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { useState } from "react";

import SubscriptionPageLayout, {
  primaryButtonClass,
  secondaryButtonClass,
} from "../SubscriptionPageLayout";

export default function UnsubscribeClient() {
  const sp = useSearchParams();
  const router = useRouter();
  const token = sp.get("token") || "";

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function confirmUnsub() {
    if (!token || loading) return;

    setError("");
    setLoading(true);

    try {
      const r = await fetch("/api/newsletter/unsubscribe/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      await r.json().catch(() => ({}));

      if (!r.ok) {
        if (r.status === 400 || r.status === 404) {
          router.replace("/newsletter/unsubscribed?status=invalid");
          return;
        }

        throw new Error("UNSUBSCRIBE_UNAVAILABLE");
      }

      router.replace("/newsletter/unsubscribed?status=ok");
      router.refresh();
    } catch {
      setError(
        "We couldn't complete your request. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <SubscriptionPageLayout
        title="Unsubscribe link is missing"
        description="Please use the unsubscribe link from your Veilora Club newsletter email."
      >
        <button
          type="button"
          className={primaryButtonClass}
          onClick={() => router.push("/")}
        >
          Back home
        </button>
      </SubscriptionPageLayout>
    );
  }

  return (
    <SubscriptionPageLayout
      title="Unsubscribe from the newsletter"
      description="Confirm that you no longer wish to receive the Veilora Club newsletter. Essential account and security communications are not affected."
    >
      {error && (
        <p
          role="alert"
          className="mb-6 text-sm leading-relaxed text-[#6E2233]"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={confirmUnsub}
          disabled={loading}
          className={primaryButtonClass}
        >
          {loading ? "Unsubscribing..." : "Yes, unsubscribe"}
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={() => router.push("/")}
          className={secondaryButtonClass}
        >
          Keep me subscribed
        </button>
      </div>
    </SubscriptionPageLayout>
  );
}
