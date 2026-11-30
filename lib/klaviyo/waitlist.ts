type WaitlistAttribution = {
  source?: string | null;
  medium?: string | null;
  campaign?: string | null;
  content?: string | null;
  term?: string | null;
  referrer?: string | null;
  landingPath?: string | null;
};

/**
 * Retired: waitlist registration is not verified ongoing marketing consent.
 * Keep the legacy entry point fail-closed for any stale caller.
 */
export async function syncWaitlistSubscriberToKlaviyo(
  _params: {
    email: string;
    name: string;
    attribution?: WaitlistAttribution;
  }
): Promise<void> {
  void _params;
  throw new Error("WAITLIST_MARKETING_SYNC_RETIRED");
}