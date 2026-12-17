// C:\Users\Asiya\projects\dalra\app\admin\brand-invites\BrandInvitesClient.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import countries from "world-countries";
import citiesByCountry from "@/lib/cities-by-country.json";

type InviteRow = {
  id: string;
  email: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
  brandId: string;
  brand: {
    name: string;
    slug: string;
  };
};

function slugify(s: string) {
  return s
    .toLowerCase()
    .trim()
    .replace(/&/g, "and")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/(^-|-$)+/g, "");
}

function toStr(v: any) {
  const s = String(v ?? "").trim();
  return s.length ? s : "";
}

function SectionCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={[
        "rounded-3xl border border-black/10 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]",
        className,
      ].join(" ")}
    >
      {children}
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.16em] text-neutral-400">
      {children}
    </label>
  );
}

function statusPill(status: "Active" | "Expired" | "Used/Revoked") {
  if (status === "Active") {
    return "border-emerald-200 bg-emerald-50 text-emerald-800";
  }
  if (status === "Expired") {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  return "border-black/10 bg-neutral-100 text-neutral-700";
}

export default function AdminBrandInvitesPage() {
  const [busy, setBusy] = useState(false);
  const submissionInProgress = useRef(false);
  const outcomeUncertain = useRef(false);

  const [invitationNotice, setInvitationNotice] =
    useState<string | null>(null);

  const [reviewRequired, setReviewRequired] =
    useState(false);
  const [initialInvitesLoaded, setInitialInvitesLoaded] =
    useState(false);

  const initialInvitesLoadedRef = useRef(false);

  const initialInvitesPending =
    !initialInvitesLoaded && !reviewRequired;

  const invitationMutationsDisabled =
    busy || reviewRequired || !initialInvitesLoaded;
  const [error, setError] = useState<string | null>(null);

  const [companyName, setCompanyName] = useState("");
  const [companySlug, setCompanySlug] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"owner" | "editor" | "viewer">("owner");

  const [countryCode, setCountryCode] = useState("GB");
  const [cityChoice, setCityChoice] = useState("Other");
  const [cityOther, setCityOther] = useState("");

  const [onboardingUrl, setOnboardingUrl] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);

  const [invites, setInvites] = useState<InviteRow[]>([]);


  const countryOptions = useMemo(() => {
    return countries
      .map((c) => ({ code: c.cca2, name: c.name.common }))
      .filter((x) => x.code && x.name)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, []);

  const cityDropdownOptions = useMemo(() => {
    const cc = String(countryCode || "").toUpperCase();
    const list = (citiesByCountry as any)?.[cc] as string[] | undefined;
    const safe = Array.isArray(list) && list.length ? list : ["Other"];
    return safe.includes("Other") ? safe : [...safe, "Other"];
  }, [countryCode]);

  const resolvedCity = useMemo(() => {
    if (cityChoice === "Other") return toStr(cityOther);
    return toStr(cityChoice);
  }, [cityChoice, cityOther]);

  const inviteStats = useMemo(() => {
    const now = Date.now();

    const active = invites.filter(
      (row) => !row.usedAt && new Date(row.expiresAt).getTime() > now
    ).length;

    const expired = invites.filter(
      (row) => !row.usedAt && new Date(row.expiresAt).getTime() <= now
    ).length;

    const usedOrRevoked = invites.filter((row) => Boolean(row.usedAt)).length;

    return {
      total: invites.length,
      active,
      expired,
      usedOrRevoked,
    };
  }, [invites]);

  function onChangeCountry(next: string) {
    const cc = String(next || "").toUpperCase();
    const list = (citiesByCountry as any)?.[cc] as string[] | undefined;
    const opts = Array.isArray(list) && list.length ? list : ["Other"];
    const first = opts[0] ?? "Other";

    setCountryCode(cc);
    setCityChoice(first);
    setCityOther("");
  }

  async function loadInvites() {
    try {
      const response = await fetch(
        "/api/admin/brand-invites/list",
        { cache: "no-store" }
      );

      const result = await response.json();

      if (
        !response.ok ||
        result?.ok !== true ||
        !Array.isArray(result.invites)
      ) {
        throw new Error("INVITATION_LIST_UNAVAILABLE");
      }

      setInvites(result.invites);

      initialInvitesLoadedRef.current = true;
      setInitialInvitesLoaded(true);
    } catch {
      outcomeUncertain.current = true;
      setReviewRequired(true);
      setError(
        "Unable to load existing invitations. Reload the page before creating or changing invitations."
      );
      throw new Error("INVITATION_LIST_UNAVAILABLE");
    }
  }

  useEffect(() => {
    void loadInvites().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function requireInvitationReview(message: string) {
    outcomeUncertain.current = true;
    setReviewRequired(true);
    setError(message);
  }

  async function refreshAfterInvitationRequest() {
    try {
      await loadInvites();
    } catch {
      requireInvitationReview(
        "Unable to refresh existing invitations. Reload the page and review the invitation list before submitting again."
      );
    }
  }

  async function handleInvitationResponse(response: Response) {
    let result: Record<string, unknown>;

    try {
      const parsed = await response.json();

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      ) {
        throw new Error("INVALID_INVITATION_RESPONSE");
      }

      result = parsed;
    } catch {
      requireInvitationReview(
        "The invitation request outcome could not be confirmed. Reload the page and check existing invitations before retrying."
      );
      return;
    }

    if (result.inviteCreated === true) {
      const link =
        typeof result.onboardingUrl === "string"
          ? result.onboardingUrl.trim()
          : "";

      const expiration =
        typeof result.expiresAt === "string"
          ? result.expiresAt
          : null;

      setOnboardingUrl(link || null);
      setExpiresAt(expiration);

      if (result.eventAccepted === true) {
        setInvitationNotice(
          "Invitation created. Klaviyo accepted the email event; actual email delivery has not been confirmed."
        );
      } else {
        setInvitationNotice(
          "Invitation created, but email event acceptance could not be confirmed. Copy the onboarding link and share it securely with the intended brand contact."
        );
      }

      await refreshAfterInvitationRequest();

      if (!link) {
        requireInvitationReview(
          "The invitation was created, but its onboarding link was not returned. Review existing invitations before continuing."
        );
      }

      return;
    }

    if (
      !response.ok &&
      response.status >= 400 &&
      response.status < 500 &&
      result.ok === false
    ) {
      const message =
        typeof result.error === "string"
          ? result.error
          : `Invitation request rejected (${response.status}).`;

      await refreshAfterInvitationRequest();

      if (!outcomeUncertain.current) {
        setError(message);
      }

      return;
    }

    requireInvitationReview(
      "The invitation request outcome could not be confirmed. An invitation may already exist. Reload the page and review existing invitations before retrying."
    );
  }

  async function submitInvitationRequest(
    endpoint: string,
    payload: Record<string, unknown>
  ) {
    if (
      !initialInvitesLoadedRef.current ||
      submissionInProgress.current ||
      outcomeUncertain.current ||
      busy ||
      reviewRequired
    ) {
      return;
    }

    submissionInProgress.current = true;
    setBusy(true);
    setError(null);
    setInvitationNotice(null);
    setOnboardingUrl(null);
    setExpiresAt(null);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      await handleInvitationResponse(response);
    } catch {
      requireInvitationReview(
        "The invitation request could not be confirmed. An invitation may already exist. Reload the page and review existing invitations before retrying."
      );
    } finally {
      submissionInProgress.current = false;
      setBusy(false);
    }
  }

  async function createInvite() {
    await submitInvitationRequest(
      "/api/admin/brand-invites/create",
      {
        companyName: toStr(companyName),
        companySlug: toStr(companySlug),
        email: toStr(email).toLowerCase(),
        role,
        countryCode: String(countryCode || "").toUpperCase(),
        city: resolvedCity || null,
      }
    );
  }

  async function revokeInvite(id: string) {
    if (
      !initialInvitesLoadedRef.current ||
      submissionInProgress.current ||
      outcomeUncertain.current ||
      busy ||
      reviewRequired
    ) {
      return;
    }

    submissionInProgress.current = true;
    setBusy(true);
    setError(null);
    setInvitationNotice(null);
    setOnboardingUrl(null);
    setExpiresAt(null);

    try {
      const response = await fetch(
        "/api/admin/brand-invites/revoke",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ id }),
        }
      );

      const result = await response.json();

      if (response.ok && result?.ok === true) {
        await refreshAfterInvitationRequest();
        return;
      }

      if (
        !response.ok &&
        response.status >= 400 &&
        response.status < 500 &&
        result?.ok === false
      ) {
        await refreshAfterInvitationRequest();

        if (!outcomeUncertain.current) {
          setError(
            typeof result.error === "string"
              ? result.error
              : `Revocation rejected (${response.status}).`
          );
        }

        return;
      }

      requireInvitationReview(
        "The revocation outcome could not be confirmed. Reload the page and review existing invitations before continuing."
      );
    } catch {
      requireInvitationReview(
        "The revocation outcome could not be confirmed. Reload the page and review existing invitations before continuing."
      );
    } finally {
      submissionInProgress.current = false;
      setBusy(false);
    }
  }

  async function resendInvite(row: InviteRow) {
    if (row.usedAt) {
      setError(
        "This invitation has already been used or invalidated. Manual review is required."
      );
      return;
    }

    await submitInvitationRequest(
      "/api/admin/brand-invites/resend",
      {
        inviteId: row.id,
      }
    );
  }

  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
  }

  const slugPreview = useMemo(() => {
    if (toStr(companySlug)) return toStr(companySlug);
    if (!toStr(companyName)) return "";
    return slugify(companyName);
  }, [companyName, companySlug]);

  return (
    <main className="min-h-screen bg-neutral-50/70">
      <div className="mx-auto max-w-[1400px] space-y-6 p-6 md:p-8">
        <section className="rounded-[28px] border border-black/10 bg-white px-6 py-6 shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:px-8">
          <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-400">
                Admin onboarding
              </div>
              <h1 className="text-3xl font-semibold tracking-tight text-black md:text-4xl">
                Brand invites
              </h1>
              <p className="max-w-3xl text-sm leading-6 text-neutral-500">
                Create invite links for brands, prefill their onboarding setup, and manage
                recent invitations from one clean control panel.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-black/10 bg-neutral-50 px-4 py-3">
                <div className="text-xs text-neutral-500">Total</div>
                <div className="mt-1 text-xl font-semibold text-black">{inviteStats.total}</div>
              </div>
              <div className="rounded-2xl border border-black/10 bg-neutral-50 px-4 py-3">
                <div className="text-xs text-neutral-500">Active</div>
                <div className="mt-1 text-xl font-semibold text-black">{inviteStats.active}</div>
              </div>
              <div className="rounded-2xl border border-black/10 bg-neutral-50 px-4 py-3">
                <div className="text-xs text-neutral-500">Expired</div>
                <div className="mt-1 text-xl font-semibold text-black">{inviteStats.expired}</div>
              </div>
              <div className="rounded-2xl border border-black/10 bg-neutral-50 px-4 py-3">
                <div className="text-xs text-neutral-500">Used / revoked</div>
                <div className="mt-1 text-xl font-semibold text-black">
                  {inviteStats.usedOrRevoked}
                </div>
              </div>
            </div>
          </div>
        </section>

        <SectionCard className="p-5 md:p-6">
          <div className="space-y-5">
            <div>
              <div className="text-lg font-semibold text-black">Create invite</div>
              <div className="mt-1 text-sm text-neutral-500">
                Generate a new onboarding link for a brand owner, editor, or viewer.
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <FieldLabel>Company name</FieldLabel>
                <input
                  className="w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-neutral-400 focus:border-black/20 focus:ring-4 focus:ring-black/5"
                  placeholder="Company name (e.g. Batul London)"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                />
              </div>

              <div>
                <FieldLabel>Company slug</FieldLabel>
                <input
                  className="w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-neutral-400 focus:border-black/20 focus:ring-4 focus:ring-black/5"
                  placeholder="Company slug (optional, e.g. batul-london)"
                  value={companySlug}
                  onChange={(e) => setCompanySlug(e.target.value)}
                />
                <div className="mt-2 text-xs text-neutral-500">
                  Slug preview:{" "}
                  <span className="font-medium text-black">{slugPreview || "—"}</span>
                </div>
              </div>

              <div className="lg:col-span-2">
                <FieldLabel>Invite email</FieldLabel>
                <input
                  className="w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-neutral-400 focus:border-black/20 focus:ring-4 focus:ring-black/5"
                  placeholder="Invite email (brand owner)"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div>
                <FieldLabel>Country</FieldLabel>
                <select
                  className="w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm outline-none transition focus:border-black/20 focus:ring-4 focus:ring-black/5"
                  value={countryCode}
                  onChange={(e) => onChangeCountry(e.target.value)}
                  aria-label="Country"
                >
                  {countryOptions.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <FieldLabel>Role</FieldLabel>
                <select
                  className="w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm outline-none transition focus:border-black/20 focus:ring-4 focus:ring-black/5"
                  value={role}
                  onChange={(e) => setRole(e.target.value as "owner" | "editor" | "viewer")}
                  aria-label="Role"
                >
                  <option value="owner">Owner</option>
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>

              <div>
                <FieldLabel>City</FieldLabel>
                <select
                  className="w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm outline-none transition focus:border-black/20 focus:ring-4 focus:ring-black/5"
                  value={cityChoice}
                  onChange={(e) => setCityChoice(e.target.value)}
                  aria-label="City"
                >
                  {cityDropdownOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <FieldLabel>Custom city</FieldLabel>
                <input
                  className="w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-neutral-400 focus:border-black/20 focus:ring-4 focus:ring-black/5 disabled:bg-neutral-50 disabled:text-neutral-400"
                  placeholder="Type city"
                  value={cityOther}
                  onChange={(e) => setCityOther(e.target.value)}
                  disabled={cityChoice !== "Other"}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                className="inline-flex items-center justify-center rounded-2xl bg-black px-4 py-3 text-sm font-medium text-white transition hover:bg-black/90 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={invitationMutationsDisabled || !toStr(companyName) || !toStr(email) || !toStr(resolvedCity)}
                onClick={createInvite}
              >
                {busy ? "Generating..." : "Generate invite link"}
              </button>
            </div>

            {initialInvitesPending ? (
              <div
                role="status"
                className="rounded-2xl border border-black/10 bg-neutral-50 px-4 py-3 text-sm text-neutral-600"
              >
                Loading existing invitations. Invitation actions will become available once loading is complete.
              </div>
            ) : null}

            {error ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </div>
            ) : null}

            {invitationNotice ? (
              <div
                role="status"
                className="rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900"
              >
                {invitationNotice}
              </div>
            ) : null}

            {reviewRequired ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <p>
                  Invitation actions are temporarily disabled.
                  Copy any available recovery link before reloading,
                  then review the existing invitation list.
                </p>
                <button
                  type="button"
                  className="mt-3 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-medium"
                  onClick={() => window.location.reload()}
                >
                  Reload and review invitations
                </button>
              </div>
            ) : null}

            {onboardingUrl ? (
              <div className="rounded-3xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                <div>
                  <div className="text-sm font-semibold text-emerald-900">Onboarding link ready</div>
                  <div className="mt-1 text-xs text-emerald-800/80">
                    Share this link with the brand so they can complete onboarding.
                  </div>
                </div>

                <div className="rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-xs break-all text-neutral-700">
                  {onboardingUrl}
                </div>

                {expiresAt ? (
                  <div className="text-xs text-neutral-600">
                    Expires: {new Date(expiresAt).toLocaleString()}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <button
                    className="inline-flex items-center justify-center rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-medium text-neutral-700 transition hover:bg-black/[0.03]"
                    onClick={() => copy(onboardingUrl)}
                  >
                    Copy link
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </SectionCard>

        <SectionCard className="overflow-hidden">
          <div className="border-b border-black/10 px-5 py-4">
            <div className="text-lg font-semibold text-black">Recent invites</div>
            <div className="mt-1 text-sm text-neutral-500">
              Review active, expired, and used invite links and regenerate them when needed.
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs font-semibold uppercase tracking-[0.12em] text-neutral-500">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Expires</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invites.map((row) => {
                  const expired = new Date(row.expiresAt).getTime() <= Date.now();
                  const status = row.usedAt ? "Used/Revoked" : expired ? "Expired" : "Active";

                  return (
                    <tr key={row.id} className="border-t border-black/6 align-top">
                      <td className="px-4 py-4">
                        <div className="font-medium text-black">{row.brand.name}</div>
                        <div className="mt-1 text-xs text-neutral-500">{row.brand.slug}</div>
                      </td>
                      <td className="px-4 py-4 text-neutral-700">{row.email}</td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex rounded-full border px-3 py-1 text-[11px] font-medium ${statusPill(
                            status
                          )}`}
                        >
                          {status}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-neutral-700">
                        {new Date(row.expiresAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap gap-2">
                          <button
                            className="inline-flex items-center justify-center rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-medium text-neutral-700 transition hover:bg-black/[0.03] disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={invitationMutationsDisabled || Boolean(row.usedAt)}
                            onClick={() => {
  const confirmed = window.confirm(
    `Create and submit a new invitation for ${row.email}?\n\n` +
      "The previous invitation will be invalidated when the replacement is created. Only the new onboarding link should be shared with the brand."
  );

  if (confirmed) {
    void resendInvite(row);
  }
}}
                          >
                            Resend
                          </button>
                          <button
                            className="inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={invitationMutationsDisabled || Boolean(row.usedAt)}
                            onClick={() => revokeInvite(row.id)}
                          >
                            Revoke
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {invites.length === 0 && (
                  <tr>
                    <td className="px-4 py-8 text-sm text-neutral-500" colSpan={5}>
                      {initialInvitesPending
                        ? "Loading invitations..."
                        : !initialInvitesLoaded
                          ? "Invitation list unavailable."
                          : "No invites yet."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="border-t border-black/10 px-5 py-4 text-xs text-neutral-500">
            Tip: “Resend” generates a fresh onboarding link that you can paste directly into your email.
          </div>
        </SectionCard>
      </div>
    </main>
  );
}