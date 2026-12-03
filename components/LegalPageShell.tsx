import Link from "next/link";
import type { ReactNode } from "react";
import CookieSettings from "@/components/CookieSettings";
import SiteShell from "@/components/SiteShell";
import { resolveLaunchAccess } from "@/lib/launch/resolveLaunchAccess";

export default async function LegalPageShell({
  children,
}: {
  children: ReactNode;
}) {
  const access = await resolveLaunchAccess();

  if (access.allowed) {
    return <SiteShell>{children}</SiteShell>;
  }

  return (
    <div className="min-h-screen w-full bg-white font-body text-black">
      <header className="border-b border-[#EDE6DC] bg-white">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-4 px-6 py-5 md:px-12">
          <Link
            href="/"
            className="font-heading text-3xl text-[#7A2A3A] md:text-4xl"
          >
            Veilora Club
          </Link>

          <Link
            href="/"
            className="text-sm font-medium text-[#7A2A3A] underline underline-offset-4 transition hover:opacity-70"
          >
            Back to homepage
          </Link>
        </div>
      </header>

      <main>{children}</main>

      <footer className="border-t border-[#EDE6DC] px-6 py-10 text-center">
        <div className="font-heading text-2xl text-[#7A2A3A]">
          Veilora Club
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-3 text-sm text-[#7A2A3A]">
          <Link
            href="/privacy-policy"
            className="underline underline-offset-4 transition hover:opacity-70"
          >
            Privacy Policy
          </Link>

          <Link
            href="/cookie-policy"
            className="underline underline-offset-4 transition hover:opacity-70"
          >
            Cookie Policy
          </Link>

          <CookieSettings />
        </div>
      </footer>
    </div>
  );
}
