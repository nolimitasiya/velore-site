// Retired historical migration. Waitlist signup alone is not authorisation
// to create a marketing subscription or reactivate a legacy audience.
// This entry point intentionally opens no database or provider connection.
if (process.env.DRY_RUN === "false") {
  console.error("WAITLIST_KLAVIYO_MIGRATION_RETIRED: live sync is disabled.");
  process.exitCode = 1;
} else {
  console.log("WAITLIST_KLAVIYO_MIGRATION_RETIRED: no records read or synced.");
}

export {};