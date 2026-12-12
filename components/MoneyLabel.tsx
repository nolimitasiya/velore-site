// C:\Users\Asiya\projects\dalra\components\MoneyLabel.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { convert, safeCurrency } from "@/lib/currency/utils";
import { formatMoney } from "@/lib/formatMoney";

type Rates = Record<string, number>;

function readCookie(name: string) {
  if (typeof document === "undefined") return "";
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : "";
}

function chosenCurrencyFromCookies(): string {
  const vc = readCookie("vc_currency");
  const dalra = readCookie("dalra_currency");
  return safeCurrency(vc || dalra || "") ?? "GBP";
}

export default function MoneyLabel({
  amount,
  currency,
  className,
  conversionNoticeOnly = false,
}: {
  amount: string | number | null | undefined;
  currency: string | null | undefined;
  className?: string;
  conversionNoticeOnly?: boolean;
}) {
  const [rates, setRates] = useState<Rates | null>(null);
  const [chosen, setChosen] = useState("GBP");

  useEffect(() => {
  const syncChosen = () => {
    setChosen(chosenCurrencyFromCookies());
  };

  syncChosen();

  window.addEventListener(
    "vc_preferences_changed",
    syncChosen
  );

  window.addEventListener(
    "vc_currency_changed",
    syncChosen
  );

  return () => {
    window.removeEventListener(
      "vc_preferences_changed",
      syncChosen
    );

    window.removeEventListener(
      "vc_currency_changed",
      syncChosen
    );
  };
}, []);

  useEffect(() => {
    let cancelled = false;

    async function loadRates() {
      try {
        const cached = sessionStorage.getItem("vc_ecb_rates");
        if (cached) {
          const parsed = JSON.parse(cached) as { at: number; rates: Rates };
          if (Date.now() - parsed.at < 1000 * 60 * 60 * 12) {
            setRates(parsed.rates);
            return;
          }
        }

        const res = await fetch("/api/currency/ecb", { cache: "no-store" });
        if (!res.ok) return;

        const data = (await res.json()) as { at: number; rates: Rates };
        if (cancelled) return;

        sessionStorage.setItem("vc_ecb_rates", JSON.stringify(data));
        setRates(data.rates);
      } catch {
        // fallback handled below
      }
    }

    loadRates();

    return () => {
      cancelled = true;
    };
  }, []);

  const display = useMemo(() => {
  const base =
    amount == null || amount === ""
      ? null
      : Number(amount);

  if (base == null || !Number.isFinite(base)) {
    return "—";
  }

  const from = safeCurrency(
    String(currency ?? "").trim().toUpperCase()
  );

  const to = safeCurrency(
    String(chosen ?? "").trim().toUpperCase()
  );

  // Never label an unknown source currency as GBP.
  if (!from) {
    return "Price unavailable";
  }

  // No rates available: display the original price and currency.
  if (!rates || !to) {
    return formatMoney(base, from);
  }

  const converted = convert(base, from, to, rates);

  // Missing conversion rate: preserve the original currency.
  if (converted == null) {
    return formatMoney(base, from);
  }

  return formatMoney(converted, to);
}, [amount, currency, chosen, rates]);

  if (conversionNoticeOnly) {
    const from = safeCurrency(currency ?? "");
    const to = safeCurrency(chosen);

    const base =
      amount == null || amount === ""
        ? null
        : Number(amount);

    const converted =
      base !== null &&
      Number.isFinite(base) &&
      from &&
      to &&
      from !== to &&
      rates
        ? convert(base, from, to, rates)
        : null;

    if (converted === null) return null;

    return (
      <span className="mt-2 block text-xs leading-relaxed text-black/60">
        Converted prices are indicative. Final prices may vary on the brand&apos;s website.
      </span>
    );
  }

  return <span className={className}>{display}</span>;
}