// C:\Users\Asiya\projects\dalra\app\page.tsx
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { headers } from "next/headers";
import Gate from "@/app/(gate)/Gate";
import LiveHome from "@/components/LiveHome";
import { getShopperPreferences } from "@/lib/shopperPreferences";
import SiteShell from "@/components/SiteShell";
import { resolveLaunchAccess } from "@/lib/launch/resolveLaunchAccess";






export default async function Page({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  headers();

  const sp = (await searchParams) ?? {};
  const shopperPrefs = await getShopperPreferences();

  const region =
    typeof sp.region === "string" ? sp.region : undefined;

  const country =
    typeof sp.country === "string" ? sp.country : shopperPrefs.country;

  const access = await resolveLaunchAccess();

  if (!access.allowed) {
    return <Gate />;
  }
  return (
     <SiteShell>
    
      <LiveHome region={region} country={country} />
       </SiteShell>
  );
}