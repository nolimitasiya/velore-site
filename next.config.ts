import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    const registrationHeaders = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Cache-Control", value: "no-store, private" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ];

    const subscriptionHeaders = [
      ...registrationHeaders,
      { key: "X-Content-Type-Options", value: "nosniff" },
    ];

    return [
      {
        source: "/account/register",
        headers: registrationHeaders,
      },
      {
        source: "/newsletter/:path*",
        headers: subscriptionHeaders,
      },
      {
        source: "/api/newsletter/confirm",
        headers: subscriptionHeaders,
      },
      {
        source: "/api/newsletter/unsubscribe/:path*",
        headers: subscriptionHeaders,
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },
};

export default nextConfig;
