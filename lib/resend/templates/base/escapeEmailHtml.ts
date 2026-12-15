/**
 * Escape untrusted values before interpolating them into
 * email HTML text or quoted HTML attributes.
 */
export function escapeEmailHtml(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Contract links must be absolute HTTPS URLs.
 * Preserve the original valid URL, including its query.
 */
export function requireHttpsEmailUrl(value: string): string {
  if (
    !value ||
    value !== value.trim() ||
    /[\u0000-\u0020\u007f]/.test(value)
  ) {
    throw new Error("Invalid email action URL.");
  }

  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid email action URL.");
  }

  if (
    url.protocol !== "https:" ||
    !url.hostname ||
    url.username ||
    url.password
  ) {
    throw new Error("Invalid email action URL.");
  }

  return value;
}