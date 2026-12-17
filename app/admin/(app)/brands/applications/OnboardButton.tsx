"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import type {
  ApplicationInvitationResolution,
} from "@/lib/brandInvites/applicationInvitationState";

type InvitationResponse = {
  ok?: boolean;
  inviteCreated?: boolean;
  inviteId?: string;
  eventAccepted?: boolean;
  onboardingUrl?: string;
  expiresAt?: string;
  error?: string;
};

type Props = {
  applicationId: string;
  invitationState: ApplicationInvitationResolution;
};

export default function OnboardButton({
  applicationId,
  invitationState,
}: Props) {
  const router = useRouter();

  const [busy, setBusy] = useState(false);

  const [invitationCreated, setInvitationCreated] =
    useState(false);

  const [outcomeUnknown, setOutcomeUnknown] =
    useState(false);

  const submitting = useRef(false);

  const { state, inviteId, expiresAt } =
    invitationState;

  const initialCreation = state === "READY";

  const replacement =
    state === "PENDING" || state === "EXPIRED";

  const actionable =
    initialCreation ||
    (replacement && Boolean(inviteId));

  async function run() {
    if (
      !actionable ||
      submitting.current ||
      invitationCreated ||
      outcomeUnknown
    ) {
      return;
    }

    const confirmation = initialCreation
      ? "This will generate a secure onboarding invitation and request delivery through Klaviyo.\n\nThe application will remain CONTRACT SIGNED until the brand creates its account.\n\nContinue?"
      : "This will generate a new seven-day onboarding invitation and request delivery through Klaviyo.\n\nThe previous invitation will be invalidated when the replacement is created. Only the new link should be shared with the brand.\n\nContinue?";

    if (!window.confirm(confirmation)) {
      return;
    }

    submitting.current = true;
    setBusy(true);

    try {
      const endpoint = initialCreation
        ? `/api/admin/brand-applications/${encodeURIComponent(applicationId)}/invite`
        : "/api/admin/brand-invites/resend";

      const payload = initialCreation
        ? { sendEmail: true }
        : { inviteId };

      let response: Response;

      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });
      } catch {
        setOutcomeUnknown(true);

        window.alert(
          "The invitation request could not be confirmed. An invitation may already have been created.\n\nCheck existing brand invitations before retrying."
        );

        return;
      }

      let result: InvitationResponse;

      try {
        const parsed = await response.json();

        if (
          !parsed ||
          typeof parsed !== "object" ||
          Array.isArray(parsed)
        ) {
          throw new Error(
            "INVALID_INVITATION_RESPONSE"
          );
        }

        result = parsed;
      } catch {
        setOutcomeUnknown(true);

        window.alert(
          "The invitation response could not be confirmed. An invitation may already have been created.\n\nCheck existing brand invitations before retrying."
        );

        return;
      }

      if (result.inviteCreated === true) {
        setInvitationCreated(true);

        const link =
          typeof result.onboardingUrl === "string"
            ? result.onboardingUrl.trim()
            : "";

        if (result.eventAccepted === true) {
          window.alert(
            "Invitation created successfully.\n\nKlaviyo accepted the onboarding email event. Actual email delivery has not yet been confirmed."
          );
        } else {
          window.alert(
            "The invitation was created, but onboarding email submission was not confirmed.\n\nDo not create another invitation. You can copy the generated link and share it with the intended brand contact."
          );
        }

        if (link) {
          window.prompt(
            "Onboarding link (copy and share securely):",
            link
          );

          router.refresh();
        } else {
          setOutcomeUnknown(true);

          window.alert(
            "The onboarding link was not returned. Review existing brand invitations before continuing."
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
        window.alert(
          typeof result.error === "string"
            ? result.error
            : `Invitation request rejected (${response.status}).`
        );

        router.refresh();
        return;
      }

      setOutcomeUnknown(true);

      window.alert(
        "The invitation outcome could not be confirmed. Check existing invitations before retrying."
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (state === "NOT_ELIGIBLE") {
    return (
      <span className="text-neutral-400">
        —
      </span>
    );
  }

  if (state === "COMPLETED") {
    return (
      <span className="whitespace-nowrap text-xs font-semibold text-purple-800">
        Completed
      </span>
    );
  }

  if (
    state === "INVALIDATED" ||
    state === "REVIEW_REQUIRED" ||
    !actionable
  ) {
    return (
      <div className="max-w-[240px] space-y-1">
        <span className="inline-flex rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
          Review required
        </span>

        <p className="text-xs leading-5 text-neutral-700">
          Review the existing brand invitation records before issuing another invitation.
        </p>
      </div>
    );
  }

  const label = busy
    ? "Submitting..."
    : outcomeUnknown
      ? "Check invitations"
      : invitationCreated
        ? "Invitation created"
        : initialCreation
          ? "Send onboarding invite"
          : state === "EXPIRED"
            ? "Renew invitation"
            : "Resend";

  const formattedExpiration = expiresAt
    ? new Date(expiresAt).toISOString()
        .slice(0, 10)
    : null;

  return (
    <div className="flex max-w-[240px] flex-col items-start gap-2">
      {state === "PENDING" ? (
        <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-900">
          Invitation pending
        </span>
      ) : null}

      {state === "EXPIRED" ? (
        <span className="inline-flex rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
          Invitation expired
        </span>
      ) : null}

      {formattedExpiration ? (
        <span className="text-xs text-neutral-700">
          {state === "EXPIRED"
            ? "Expired"
            : "Expires"}{" "}
          {formattedExpiration} (UTC)
        </span>
      ) : null}

      <button
        type="button"
        onClick={run}
        disabled={
          busy ||
          invitationCreated ||
          outcomeUnknown
        }
        className="inline-flex min-h-10 max-w-full items-center justify-center rounded-2xl border border-black bg-black px-4 py-2 text-center text-xs font-semibold uppercase tracking-[0.10em] text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {label}
      </button>

      {outcomeUnknown ? (
        <div className="space-y-2">
          <p className="text-xs leading-5 text-neutral-700">
            Review the existing invitation before submitting again.
          </p>

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-xl border border-black/20 bg-white px-3 py-2 text-xs font-medium text-black"
          >
            Reload and review
          </button>
        </div>
      ) : null}
    </div>
  );
}
