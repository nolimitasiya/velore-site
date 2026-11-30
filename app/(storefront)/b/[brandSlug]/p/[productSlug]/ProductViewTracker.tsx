"use client";

import { isClientOptionalAnalyticsAuthorized } from "@/lib/analytics/clientAnalyticsAuthorization";
import { useClientAnalyticsAuthorization } from "@/lib/analytics/useClientAnalyticsAuthorization";

import { useEffect, useRef } from "react";

export default function ProductViewTracker({ productId }: { productId: string }) {
  const fired = useRef(false);
  const analyticsAuthorized = useClientAnalyticsAuthorization();

  useEffect(() => {
    if (!analyticsAuthorized || !isClientOptionalAnalyticsAuthorized()) return;
    if (fired.current) return;
    fired.current = true;

    fetch("/api/clicks/product-view", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId }),
      keepalive: true,
    }).catch(() => {});
  }, [productId, analyticsAuthorized]);

  return null;
}