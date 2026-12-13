export type TrendMetric =
  | "signups"
  | "searches"
  | "productViews"
  | "wishlistAdds"
  | "shopClicks";

const metricLabels: Record<
  TrendMetric,
  readonly [string, string]
> = {
  signups: ["signup", "signups"],
  searches: ["search", "searches"],
  productViews: ["product view", "product views"],
  wishlistAdds: ["wishlist add", "wishlist adds"],
  shopClicks: ["shop click", "shop clicks"],
};

export function formatTrendMetric(
  value: number,
  metric: TrendMetric,
): string {
  const labels = metricLabels[metric];

  if (!labels) {
    throw new Error("Unsupported trend chart metric.");
  }

  return `${value} ${labels[value === 1 ? 0 : 1]}`;
}
