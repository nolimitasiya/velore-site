const TOKEN = /^[a-f0-9]{64}$/;

// A new invitation uses a URL fragment, not a query parameter. Browsers do
// not transmit fragments to the web server in HTTP request URLs.
export function buildRegistrationInvitationPath(token: string): string {
  if (!TOKEN.test(token)) throw new Error("Invalid invitation token.");
  return `/account/register#invite=${token}`;
}

// null: normal signup; empty string: invalid/ambiguous invitation. Retain
// support for a previously issued query link without accepting two tokens.
export function readRegistrationInvitation(query: string, hash: string): string | null {
  const values = [
    ...new URLSearchParams(query).getAll("invite"),
    ...new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash).getAll("invite"),
  ];
  if (values.length === 0) return null;
  if (values.length !== 1 || !TOKEN.test(values[0])) return "";
  return values[0];
}
