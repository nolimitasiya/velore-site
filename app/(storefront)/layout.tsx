import { redirect } from "next/navigation";
import SiteShell from "@/components/SiteShell";
import { resolveLaunchAccess } from "@/lib/launch/resolveLaunchAccess";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function StorefrontLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const access = await resolveLaunchAccess();

  if (!access.allowed) {
    redirect("/?locked=1");
  }

  return <SiteShell>{children}</SiteShell>;
}
