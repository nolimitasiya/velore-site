import LegalPageShell from "@/components/LegalPageShell";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function CookiePolicyPage() {
  return (
    <LegalPageShell>
      <section className="mx-auto w-full max-w-[1800px] px-8 py-16 md:py-24">
        <div className="mx-auto max-w-3xl text-center">
          <p className="mb-4 text-sm uppercase tracking-[0.18em] text-black/50">
            Cookies Policy
          </p>

          <h1 className="font-heading text-2xl leading-tight md:text-5xl">
            How we use cookies on Veilora Club.
          </h1>

          <p className="mt-6 mx-auto max-w-2xl text-base leading-8 text-black/70 md:text-lg">
            Please read this policy carefully as it explains how we use cookies
            and similar technologies on our Website.
          </p>
        </div>

        <div className="mt-16 mx-auto max-w-5xl space-y-10 text-black/70 leading-8">
          <div>
            <p>
              Please read this cookie policy carefully as it contains important
              information on who we are and how we use cookies on our Website.
              This policy should be read together with our Privacy Policy which
              sets out who we are, how to contact us, what data is collected, and
              your rights in relation to your personal information.
            </p>
          </div>

          {/* 1 COOKIES */}
          <div>
            <h2 className="font-heading text-xl text-black">
              1 COOKIES AND SIMILAR TECHNOLOGIES
            </h2>

            <p className="mt-4">
              Cookies are small text files stored on your device when
              you use a website. We also use other browser storage
              technologies, including local storage and session
              storage.
            </p>

            <p className="mt-4">
              These technologies support account access, security,
              website preferences and, where permitted, optional
              analytics. Different features may use different
              storage technologies.
            </p>

            <p className="mt-4">
              During restricted pre-launch access, optional
              behavioural analytics are not activated. A cookie
              preference banner may be displayed when you access
              the storefront and have not already recorded a
              preference.
            </p>

            <p className="mt-4">
              You can access Cookie Settings to manage your
              optional analytics preferences, including when the
              preference banner is not displayed.
            </p>
          </div>

          {/* 2 CONSENT */}
          <div>
            <h2 className="font-heading text-xl text-black">
              2 CONSENT AND MANAGING YOUR PREFERENCES
            </h2>

            <p className="mt-4">
              We use storage technologies to provide account
              access, maintain security, remember your privacy
              choices and support website features you use.
            </p>

            <p className="mt-4">
              Optional analytics require your consent and are
              subject to the access and analytics permissions
              applicable to the Website. Accepting optional
              analytics does not override restricted access
              or enable tracking where analytics are unavailable.
            </p>

            <p className="mt-4">
              You can accept or reject optional analytics and
              change your preference through Cookie Settings.
              Withdrawing consent stops further optional analytics
              processing under that preference and triggers
              the removal of supported analytics storage.
            </p>

            <p className="mt-4">
              Cookie preferences are separate from email
              marketing preferences. Accepting optional analytics
              does not subscribe you to promotional emails.
            </p>
          </div>

          {/* 3 TABLE */}
          <div>
            <h2 className="font-heading text-xl text-black">
              3 OUR USE OF COOKIES AND BROWSER STORAGE
            </h2>

            <p className="mt-4">
              The following table describes the principal storage
              technologies used by Veilora Club. Some are only
              used when you access particular features or sign
              into an account.
            </p>

            <div className="mt-6 overflow-x-auto">
              <table className="w-full min-w-[720px] border border-black/10 text-sm">
                <thead className="bg-black/5 text-left">
                  <tr>
                    <th scope="col" className="p-3">Category</th>
                    <th scope="col" className="p-3">Identifier</th>
                    <th scope="col" className="p-3">Purpose</th>
                    <th scope="col" className="p-3">Duration</th>
                  </tr>
                </thead>

                <tbody className="divide-y">
                  <tr>
                    <td className="p-3">Privacy preferences</td>
                    <td className="p-3 break-all">
                      vc_cookie_consent
                    </td>
                    <td className="p-3">
                      Remembers your optional analytics choice.
                    </td>
                    <td className="p-3">
                      365 days
                    </td>
                  </tr>

                  <tr>
                    <td className="p-3">Authentication</td>
                    <td className="p-3 break-all">
                      shopper_authed
                    </td>
                    <td className="p-3">
                      Supports authenticated shopper accounts.
                    </td>
                    <td className="p-3">30 days</td>
                  </tr>

                  <tr>
                    <td className="p-3">Authentication</td>
                    <td className="p-3 break-all">
                      admin_authed, brand_authed, brand_id
                    </td>
                    <td className="p-3">
                      Supports administrator and brand account
                      access and account context.
                    </td>
                    <td className="p-3">12 hours</td>
                  </tr>

                  <tr>
                    <td className="p-3">Restricted access</td>
                    <td className="p-3 break-all">
                      graduation_campaign_authed
                    </td>
                    <td className="p-3">
                      Supports access to restricted campaign
                      content when available.
                    </td>
                    <td className="p-3">12 hours</td>
                  </tr>

                  <tr>
                    <td className="p-3">Website preferences</td>
                    <td className="p-3 break-all">
                      vc_country, vc_currency,
                      dalra_country, dalra_currency
                    </td>
                    <td className="p-3">
                      Remembers country and currency preferences,
                      including compatibility with earlier
                      versions of the Website.
                    </td>
                    <td className="p-3">365 days</td>
                  </tr>

                  <tr>
                    <td className="p-3">Website preferences</td>
                    <td className="p-3 break-all">
                      vc_prefs_dismissed
                    </td>
                    <td className="p-3">
                      Remembers dismissal of the website
                      preferences prompt.
                    </td>
                    <td className="p-3">365 days</td>
                  </tr>

                  <tr>
                    <td className="p-3">Optional analytics</td>
                    <td className="p-3 break-all">
                      vc_session
                    </td>
                    <td className="p-3">
                      Identifies an analytics session when
                      optional analytics are authorised.
                    </td>
                    <td className="p-3">30 minutes</td>
                  </tr>

                  <tr>
                    <td className="p-3">Optional analytics</td>
                    <td className="p-3 break-all">
                      vc_attribution
                    </td>
                    <td className="p-3">
                      Retains acquisition source and campaign
                      information for authorised analytics.
                    </td>
                    <td className="p-3">30 days</td>
                  </tr>

                  <tr>
                    <td className="p-3">Optional analytics</td>
                    <td className="p-3 break-all">
                      vc_diary_read_*
                    </td>
                    <td className="p-3">
                      Helps prevent repeated counting of an
                      editorial article read.
                    </td>
                    <td className="p-3">24 hours</td>
                  </tr>

                  <tr>
                    <td className="p-3">
                      Optional third-party analytics
                    </td>
                    <td className="p-3 break-all">
                      Google Analytics cookies, including _ga
                      and _ga_*
                    </td>
                    <td className="p-3">
                      Measures website usage when Google
                      Analytics is configured and authorised.
                    </td>
                    <td className="p-3">
                      Depends on the applicable Google
                      Analytics configuration
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <h3 className="mt-8 font-heading text-lg text-black">
              Other browser storage
            </h3>

            <p className="mt-4">
              Local storage can remain on your device between
              visits. Session storage generally remains available
              during the browser tab&apos;s session. Browser
              settings and storage removal may affect availability.
            </p>

            <div className="mt-6 overflow-x-auto">
              <table className="w-full min-w-[720px] border border-black/10 text-sm">
                <thead className="bg-black/5 text-left">
                  <tr>
                    <th scope="col" className="p-3">Identifier</th>
                    <th scope="col" className="p-3">Storage</th>
                    <th scope="col" className="p-3">Purpose</th>
                    <th scope="col" className="p-3">Duration</th>
                  </tr>
                </thead>

                <tbody className="divide-y">
                  <tr>
                    <td className="p-3 break-all">
                      vc:analytics-consent:revision:v1,
                      vc:analytics-consent:withdrawal:v1,
                      vc:analytics-consent:ack:v1,
                      vc:analytics-consent:unsafe:v1
                    </td>
                    <td className="p-3">Local storage</td>
                    <td className="p-3">
                      Coordinates privacy preferences and
                      withdrawal across browser tabs.
                    </td>
                    <td className="p-3">
                      No fixed automatic expiry configured
                    </td>
                  </tr>

                  <tr>
                    <td className="p-3 break-all">
                      vc_prefs_modal_handled,
                      vc_newsletter_modal_handled,
                      velore_newsletter_dismissed_v1
                    </td>
                    <td className="p-3">Local storage</td>
                    <td className="p-3">
                      Coordinates website prompts and remembers
                      dismissal choices.
                    </td>
                    <td className="p-3">
                      No fixed automatic expiry configured
                    </td>
                  </tr>

                  <tr>
                    <td className="p-3 break-all">
                      dalra_location
                    </td>
                    <td className="p-3">Local storage</td>
                    <td className="p-3">
                      Remembers country and currency preferences.
                    </td>
                    <td className="p-3">
                      No fixed automatic expiry configured
                    </td>
                  </tr>

                  <tr>
                    <td className="p-3 break-all">
                      dalra_recent_searches
                    </td>
                    <td className="p-3">Local storage</td>
                    <td className="p-3">
                      Remembers up to six recent searches
                      in the mobile search interface.
                    </td>
                    <td className="p-3">
                      No fixed automatic expiry configured
                    </td>
                  </tr>

                  <tr>
                    <td className="p-3 break-all">
                      vc_ecb_rates
                    </td>
                    <td className="p-3">Session storage</td>
                    <td className="p-3">
                      Caches currency exchange rates.
                    </td>
                    <td className="p-3">
                      Browser session; cached rates checked
                      for freshness after 12 hours
                    </td>
                  </tr>

                  <tr>
                    <td className="p-3 break-all">
                      vc_diary_sent_*
                    </td>
                    <td className="p-3">Session storage</td>
                    <td className="p-3">
                      Optional analytics marker that helps
                      prevent repeated article-read events.
                    </td>
                    <td className="p-3">Browser session</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <h3 className="mt-8 font-heading text-lg text-black">
              Acquisition and external retailer links
            </h3>

            <p className="mt-4">
              Campaign parameters, including utm_source,
              utm_medium and utm_campaign, may appear in
              website addresses. These parameters are not
              themselves cookies. Individual acquisition
              attribution through our optional analytics
              is subject to applicable analytics permissions.
            </p>

            <p className="mt-4">
              Veilora Club may receive commission when you
              purchase through eligible retailer links.
              When you leave Veilora Club for a retailer&apos;s
              website, that retailer or its affiliate providers
              may use their own cookies and tracking
              technologies.
            </p>

            <p className="mt-4">
              External websites have their own privacy
              information and cookie controls. Your Veilora
              Club cookie preferences do not automatically
              control storage on those external websites.
            </p>
          </div>
          {/* 4 TURN OFF */}
          <div>
            <h2 className="font-heading text-xl text-black">
              4 HOW TO TURN OFF COOKIES
            </h2>
            <p className="mt-4">
              You can change your device settings to refuse cookies. Please note
              that doing so may affect the functionality of this Website and
              others you use.
            </p>
          </div>

          {/* 5 CHANGES */}
          <div>
            <h2 className="font-heading text-xl text-black">
              5 CHANGES TO THIS POLICY
            </h2>
            <p className="mt-4">
              This policy was published on 27/04/2026 and last updated on
              27/04/2026. We may update this policy from time to time and will
              notify you via the Website or by email where appropriate.
            </p>
          </div>
        </div>

        <div className="mt-20 border-t border-black/10 pt-12 text-center">
          <div className="mx-auto max-w-3xl">
            <p className="text-black/60 italic">With care,</p>
            <p className="mt-1 font-heading text-lg tracking-[0.08em] uppercase">
              Veilora Club
            </p>
          </div>
        </div>
      </section>
    </LegalPageShell>
  );
}