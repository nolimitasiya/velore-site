"use client";

import { useEffect, useState } from "react";
import { convert, safeCurrency } from "@/lib/currency/utils";
import { formatMoney } from "@/lib/formatMoney";

type Rates = Record<string, number>;

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : "";
}


export function formatPrice(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function useShopperCurrency() {
  const [currency, setCurrency] = useState<string>("GBP");
  const [rates, setRates] = useState<Rates | null>(null);

  useEffect(() => {
    // Read currency from cookie (vc_currency takes priority)
    const saved =
      readCookie("vc_currency") || readCookie("dalra_currency") || "GBP";
    setCurrency(saved.toUpperCase());

    // Listen for currency changes via the preferences modal
    function onPrefChange(e: Event) {
      const detail = (e as CustomEvent).detail;
      if (detail?.currency) setCurrency(detail.currency.toUpperCase());
    }
    window.addEventListener("vc_preferences_changed", onPrefChange);

    // Fetch ECB rates
    fetch("/api/currency/ecb")
      .then((r) => r.json())
      .then((data) => {
        if (data?.rates) setRates(data.rates);
      })
      .catch(() => {}); // silent fail — prices will show in original currency

    return () => window.removeEventListener("vc_preferences_changed", onPrefChange);
  }, []);

  // Convert a price string from its original currency to the shopper's currency
  function convertPrice(
    amount: string | null,
    fromCurrency: string
  ): string | null {
    if (amount == null || amount.trim() === "") return null;

    const num = Number(amount);
    if (!Number.isFinite(num)) return null;

    const from = safeCurrency(fromCurrency);
    const to = safeCurrency(currency);

    if (!from) return "Price unavailable";

    const converted = convertAmount(num, from);

    if (converted === null || !to) {
      return formatMoney(num, from);
    }

    return formatMoney(converted, to);
  }

  // Null means no accurate conversion is currently possible.
  function convertAmount(
    amount: number,
    fromCurrency: string
  ): number | null {
    const from = safeCurrency(fromCurrency);
    const to = safeCurrency(currency);

    if (!from || !to || !Number.isFinite(amount)) return null;
    if (from === to) return amount;
    if (!rates) return null;

    return convert(amount, from, to, rates);
  }

  return { currency, rates, convertPrice, convertAmount, formatPrice: (n: number) => formatPrice(n, currency) };
}