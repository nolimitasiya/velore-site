import type { ReactNode } from "react";
import LegalFooter from "@/components/LegalFooter";

export const primaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded " +
  "bg-[#7B2D3E] px-6 py-3 text-sm font-medium text-white " +
  "transition hover:bg-[#6a2535] disabled:cursor-not-allowed " +
  "disabled:opacity-50 focus-visible:outline focus-visible:outline-2 " +
  "focus-visible:outline-offset-4 focus-visible:outline-[#7B2D3E]";

export const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded " +
  "border border-[#7B2D3E] bg-white px-6 py-3 text-sm " +
  "font-medium text-[#7B2D3E] transition hover:bg-[#FAF8F4] " +
  "focus-visible:outline focus-visible:outline-2 " +
  "focus-visible:outline-offset-4 focus-visible:outline-[#7B2D3E]";

export default function SubscriptionPageLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen w-full flex-col bg-[#faf8f4] font-body text-[#1a0a0e]">
      <header className="bg-[#7B2D3E] px-6 py-8 text-center sm:px-8">
        <a
          href="/"
          aria-label="Veilora Club homepage"
          className="font-heading text-3xl tracking-[0.08em] text-white transition-opacity hover:opacity-80"
        >
          Veilora Club
        </a>

        <div className="mt-1 text-[11px] uppercase tracking-[0.25em] text-white/80">
          Subscription Preferences
        </div>

        <p className="mt-4 font-heading text-2xl leading-[1.15] text-white xl:text-3xl">
          The home of global modest{" "}
          <span className="italic text-[#f2c4a0]">fashion.</span>
        </p>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-12 sm:py-16">
        <div className="w-full max-w-lg">
          <div className="rounded-2xl border border-[#e8ddd4] bg-white p-6 sm:p-10 md:p-12">
            <p className="text-[11px] uppercase tracking-[0.22em] text-[#7B2D3E]">
              Subscription Preferences
            </p>

            <h1 className="mt-3 font-heading text-3xl leading-tight text-[#1a0a0e]">
              {title}
            </h1>

            <p className="mt-2 text-sm leading-relaxed text-[#6b5c4e]">
              {description}
            </p>

            {children && (
              <>
                <div className="my-7 flex items-center gap-3">
                  <div className="h-px flex-1 bg-[#d8c9b5]" />
                  <span className="text-[11px] tracking-[0.12em] text-[#6b5c4e]">
                    Subscription Preferences
                  </span>
                  <div className="h-px flex-1 bg-[#d8c9b5]" />
                </div>

                <div>{children}</div>
              </>
            )}
          </div>
        </div>
      </main>

        <LegalFooter />
    </div>
  );
}
