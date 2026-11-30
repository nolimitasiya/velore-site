import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { syncWaitlistSubscriberToKlaviyo } from "../klaviyo/waitlist";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("waitlist marketing safeguard", () => {
  const route = readFileSync(
    resolve(process.cwd(), "app/api/waitlist/route.ts"),
    "utf8"
  );

  it("does not automatically subscribe waitlist signups", () => {
    expect(route).not.toContain(
      "syncWaitlistSubscriberToKlaviyo"
    );
  });

  it("preserves waitlist registration", () => {
    expect(route).toContain(
      "prisma.waitlistSubscriber.create"
    );
  });

  it("preserves existing subscriber handling", () => {
    expect(route).toContain(
      "alreadyJoined: true"
    );
  });

  it("preserves acquisition attribution", () => {
    expect(route).toContain(
      "acquisitionSource:"
    );
    expect(route).toContain(
      "analyticsSessionId:"
    );
  });
});

describe("retired waitlist provider entry points", () => {
  it("rejects a legacy sync before any provider request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(syncWaitlistSubscriberToKlaviyo({
        email: "fictional@example.invalid",
        name: "Fictional Shopper",
      })).rejects.toThrow("WAITLIST_MARKETING_SYNC_RETIRED");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  const migration = readFileSync(
    resolve(process.cwd(), "scripts/migrate-waitlist-to-klaviyo.ts"),
    "utf8"
  );

  it("contains no database or provider transport", () => {
    expect(migration).not.toMatch(/PrismaClient|\bfetch\s*\(|\bimport\s/);
    expect(migration).not.toContain("SUBSCRIBED");
  });

  it.each([
    { mode: "true", exit: 0 },
    { mode: "false", exit: 1 },
  ])("does not execute a migration in DRY_RUN=$mode", ({ mode, exit }) => {
    // The retired entry point is valid JavaScript as well as TypeScript.
    // Use a clean child process with no provider or database credentials.
    const result = spawnSync(process.execPath, ["--input-type=module", "--eval", migration], {
      encoding: "utf8",
      env: { DRY_RUN: mode, NODE_ENV: "test", RESEND_API_KEY: "", RESEND_FROM_EMAIL: "" },
      windowsHide: true,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(exit);
    expect(result.stdout + result.stderr).toContain("WAITLIST_KLAVIYO_MIGRATION_RETIRED");
  });
});
