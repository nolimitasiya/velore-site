"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { readRegistrationInvitation } from "@/lib/waitlist/registrationInvitationLink";

export default function RegisterClient({
  invitationRequired = false,
}: {
  invitationRequired?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  // The fragment is available only in the browser. Do not enable registration
  // until it has been read, including on hydration and after a URL change.
  const [invitationInput, setInvitationInput] = useState<{
    query: string; token: string | null;
  } | null>(null);
  useEffect(() => {
    const sync = () => setInvitationInput({ query, token: readRegistrationInvitation(query, window.location.hash) });
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [query]);
  const invitationReady = invitationInput !== null && invitationInput.query === query;
  const invitationToken = invitationInput && invitationReady ? invitationInput.token : null;

  const missingRequiredInvitation =
    invitationReady &&
    invitationRequired &&
    invitationToken === null;

  useEffect(() => {
    if (missingRequiredInvitation) {
      router.replace("/?locked=1");
    }
  }, [missingRequiredInvitation, router]);
  const [invitationStatus, setInvitationStatus] = useState<
    "none" | "loading" | "valid" | "invalid"
  >("none");

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [validatedToken, setValidatedToken] = useState<string | null>(null);
  useEffect(() => {
    if (!invitationReady) return;
    setValidatedToken(null);
    if (invitationToken === null) {
      setInvitationStatus("none");
      return;
    }

    let cancelled = false;

    if (!/^[a-f0-9]{64}$/.test(invitationToken)) {
      setInvitationStatus("invalid");
      return;
    }
    setInvitationStatus("loading");
    setFirstName("");
    setLastName("");
    setEmail("");

    async function loadInvitation() {
      try {
        const response = await fetch(
          "/api/account/auth/invitation",
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
            },
            cache: "no-store",
            body: JSON.stringify({
              token: invitationToken,
            }),
          }
        );

        const result = await response.json();

        if (cancelled) return;

        if (
          !response.ok ||
          typeof result.email !== "string"
        ) {
          setInvitationStatus("invalid");
          return;
        }

        const fullName =
          typeof result.name === "string"
            ? result.name.trim()
            : "";

        const nameParts = fullName.split(/\s+/).filter(Boolean);

        setFirstName(nameParts.shift() ?? "");
        setLastName(nameParts.join(" "));
        setEmail(result.email);
        setValidatedToken(invitationToken);
        setInvitationStatus("valid");
      } catch {
        if (!cancelled) {
          setInvitationStatus("invalid");
        }
      }
    }

    void loadInvitation();

    return () => {
      cancelled = true;
    };
  }, [invitationToken, invitationReady]);
  const [password, setPassword] = useState("");
  const [dateOfBirth, setDateOfBirth] =  useState("");
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  

  async function onRegister(e: React.FormEvent) {
    e.preventDefault();

    if (
      !invitationReady ||
      missingRequiredInvitation ||
      (invitationToken !== null && (invitationStatus !== "valid" || validatedToken !== invitationToken))
    ) {
      setErr(
        "Please wait for your invitation to be validated."
      );
      return;
    }
    const passwordErrors: string[] = [];

if (password.length < 10) {
  passwordErrors.push(
    "Password must be at least 10 characters."
  );
}

if (!/[a-z]/.test(password)) {
  passwordErrors.push(
    "Password must include a lowercase letter."
  );
}

if (!/[A-Z]/.test(password)) {
  passwordErrors.push(
    "Password must include an uppercase letter."
  );
}

if (!/[0-9]/.test(password)) {
  passwordErrors.push(
    "Password must include a number."
  );
}

if (!/[^A-Za-z0-9]/.test(password)) {
  passwordErrors.push(
    "Password must include a symbol."
  );
}

if (passwordErrors.length > 0) {
  setErr(passwordErrors[0]);
  return;
}

    if (!dateOfBirth) {
  setErr("Please enter your date of birth.");
  return;
}

const dob =
  new Date(`${dateOfBirth}T00:00:00.000Z`);

if (
  Number.isNaN(
    dob.getTime()
  )
) {
  setErr(
    "Please enter a valid date of birth."
  );
  return;
}

const today =
  new Date();

let age =
  today.getUTCFullYear() -
  dob.getUTCFullYear();

const monthDifference =
  today.getUTCMonth() -
  dob.getUTCMonth();

if (
  monthDifference < 0 ||
  (
    monthDifference === 0 &&
    today.getUTCDate() <
      dob.getUTCDate()
  )
) {
  age -= 1;
}

if (age < 13) {
  setErr(
    "You must be at least 13 years old to create a Veilora account."
  );
  return;
}
setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/account/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email,
          password,
          firstName,
          lastName,
          dateOfBirth,
          marketingConsent: age >= 18 && marketingConsent,
          invitationToken:
            invitationStatus === "valid"
              ? invitationToken
              : undefined,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(j?.error ?? `Registration failed (${r.status})`);
        return;
      }
      window.location.assign("/account/verify-email");
    } finally {
      setBusy(false);
    }
  }

  const ageForMarketing = (() => {
    if (!dateOfBirth) return null;

    const dob = new Date(`${dateOfBirth}T00:00:00.000Z`);

    if (Number.isNaN(dob.getTime())) return null;

    const today = new Date();

    let age = today.getUTCFullYear() - dob.getUTCFullYear();

    const monthDifference = today.getUTCMonth() - dob.getUTCMonth();

    if (
      monthDifference < 0 ||
      (monthDifference === 0 && today.getUTCDate() < dob.getUTCDate())
    ) {
      age -= 1;
    }

    return age;
  })();

  const invitationValidated =
    invitationReady &&
    invitationToken !== null &&
    invitationStatus === "valid" &&
    validatedToken === invitationToken;

  if (!invitationReady || missingRequiredInvitation) {
    return (
      <div className="max-w-md mx-auto p-6" role="status">
        {missingRequiredInvitation
          ? "Returning to the waitlist..."
          : "Loading registration..."}
      </div>
    );
  }

  if (invitationToken !== null && invitationStatus === "invalid") {
    return (
      <AuthShell
        title="Invitation unavailable."
        subtitle={invitationRequired ? "Join our waitlist to hear when Veilora Club opens." : "You can still create your Veilora Club account."}
        variant="shopper"
      >
        <p role="alert" className="mb-4 text-sm text-red-700">
          This invitation is invalid, expired or unavailable.
        </p>
        <a
          href={invitationRequired ? "/?locked=1" : "/account/register"}
          className="text-sm underline underline-offset-4"
        >
          {invitationRequired ? "Return to waitlist" : "Create an account"}
        </a>
      </AuthShell>
    );
  }

  if (invitationToken !== null && !invitationValidated) {
    return (
      <div className="max-w-md mx-auto p-6" role="status">
        Validating your invitation...
      </div>
    );
  }

  return (
    <AuthShell
      title="Create your account."
      subtitle="Join Veilora Club to save favourites and track your style."
      variant="shopper"
    >

      <form onSubmit={onRegister} className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] uppercase tracking-[0.14em] text-[#6b5c4e]">
              First name
            </label>
            <input
              type="text"
              className="mt-1 w-full rounded border border-[#d8c9b5] bg-white px-4 py-3 text-sm text-[#1a0a0e] placeholder:text-[#c0b0a0] outline-none focus:border-[#7B2D3E]"
              placeholder="Doha"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
            />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-[0.14em] text-[#6b5c4e]">
              Last name
            </label>
            <input
              type="text"
              className="mt-1 w-full rounded border border-[#d8c9b5] bg-white px-4 py-3 text-sm text-[#1a0a0e] placeholder:text-[#c0b0a0] outline-none focus:border-[#7B2D3E]"
              placeholder="Nuur"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
            />
          </div>
        </div>

        <div>
  <label className="text-[11px] uppercase tracking-[0.14em] text-[#6b5c4e]">
    Date of birth
  </label>

  <input
    type="date"
    className="mt-1 w-full rounded border border-[#d8c9b5] bg-white px-4 py-3 text-sm text-[#1a0a0e] outline-none focus:border-[#7B2D3E]"
    value={dateOfBirth}
    onChange={(e) => {
      setDateOfBirth(e.target.value);
      setMarketingConsent(false);
    }}
    required
  />

  <p className="mt-1.5 text-[11px] text-[#a89280]">
    Used to personalise your Veilora experience and understand our audience.
  </p>
</div>

        <div>
          <label className="text-[11px] uppercase tracking-[0.14em] text-[#6b5c4e]">
            Email address
          </label>
          <input
            type="email"
            className="mt-1 w-full rounded border border-[#d8c9b5] bg-white px-4 py-3 text-sm text-[#1a0a0e] placeholder:text-[#c0b0a0] outline-none focus:border-[#7B2D3E]"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            readOnly={invitationToken !== null}
            required
          />
        </div>

        <div>
          <label className="text-[11px] uppercase tracking-[0.14em] text-[#6b5c4e]">
            Password
          </label>
          <input
            type="password"
            className="mt-1 w-full rounded border border-[#d8c9b5] bg-white px-4 py-3 text-sm text-[#1a0a0e] placeholder:text-[#c0b0a0] outline-none focus:border-[#7B2D3E]"
            placeholder="Create a secure password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={10}
          />
          <p className="mt-1.5 text-[11px] leading-relaxed text-[#a89280]">
  At least 10 characters, including an uppercase
  letter, lowercase letter, number and symbol.
</p>
        </div>

        <div className="rounded border border-[#e6d9c9] bg-[#faf7f3] px-4 py-4">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={ageForMarketing !== null && ageForMarketing >= 18 && marketingConsent}
              onChange={(e) => setMarketingConsent(e.target.checked)}
              disabled={ageForMarketing === null || ageForMarketing < 18}
              className="mt-1 h-4 w-4 shrink-0 accent-[#7B2D3E]"
            />
            <span className="text-xs leading-relaxed text-[#6b5c4e]">
              I'd love to receive updates from Veilora Club, including new brands,
              curated collections and exclusive discoveries. I can unsubscribe at any time.
            </span>
          </label>
          {ageForMarketing !== null && ageForMarketing < 18 && (
            <p className="mt-2 text-[11px] text-[#a89280]">
              Marketing updates are available to shoppers aged 18 or over.
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={
            busy ||
            !invitationReady ||
            !email ||
            !password ||
            !dateOfBirth ||
            (invitationToken !== null &&
              (invitationStatus !== "valid" || validatedToken !== invitationToken))
          }
          className="w-full rounded bg-[#7B2D3E] px-4 py-3.5 text-sm tracking-wide text-white transition hover:bg-[#6a2535] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Creating account..." : "Create account →"}
        </button>

        <div className="text-center text-xs">
          <a
            href="/account/login"
            className="text-[#a89280] underline underline-offset-4 hover:text-[#7B2D3E]"
          >
            Already have an account? Sign in
          </a>
        </div>

        {err && (
          <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {err}
          </div>
        )}

        <p className="text-[11px] leading-relaxed text-[#a89280]">
          By creating an account you agree to our{" "}
          <a href="/terms" className="underline underline-offset-4 hover:text-[#7B2D3E]">
            terms
          </a>{" "}
          and{" "}
          <a href="/privacy-policy" className="underline underline-offset-4 hover:text-[#7B2D3E]">
            privacy policy
          </a>.
        </p>
      </form>
    </AuthShell>
  );
}
