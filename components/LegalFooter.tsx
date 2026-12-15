import CookieSettings from "@/components/CookieSettings";

const legalLinks = [
  { label: "Privacy Policy", href: "/privacy-policy" },
  { label: "Cookie Policy", href: "/cookie-policy" },
  { label: "Terms & Conditions", href: "/terms" },
];

const linkClass =
  "text-[#7B2D3E] transition-colors hover:underline " +
  "underline-offset-4 focus-visible:outline " +
  "focus-visible:outline-2 focus-visible:outline-offset-4";

export default function LegalFooter() {
  return (
    <footer className="mt-auto w-full border-t border-[#e8ddd4] bg-[#faf8f4] font-body">
      <div className="flex w-full flex-col items-center justify-between gap-3 px-6 py-5 text-center text-xs text-[#6b5c4e] md:flex-row md:gap-6 md:px-10 md:text-left">
        <p className="shrink-0">
          &copy; {new Date().getFullYear()} Veilora Club
        </p>

        <nav
          aria-label="Legal and privacy"
          className="flex flex-wrap items-center justify-center gap-x-4 gap-y-3"
        >
          {legalLinks.map((link, index) => (
            <div
              key={link.href}
              className="flex items-center gap-4"
            >
              {index > 0 && (
                <span
                  aria-hidden="true"
                  className="hidden text-[#d8c9b5] md:inline"
                >
                  |
                </span>
              )}

              <a
                href={link.href}
                referrerPolicy="no-referrer"
                className={linkClass}
              >
                {link.label}
              </a>
            </div>
          ))}

          <span
            aria-hidden="true"
            className="hidden text-[#d8c9b5] md:inline"
          >
            |
          </span>

          <div className="text-[#7B2D3E]">
            <CookieSettings />
          </div>
        </nav>
      </div>
    </footer>
  );
}
