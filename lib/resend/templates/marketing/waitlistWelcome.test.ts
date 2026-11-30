import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { waitlistWelcomeEmail } from "./waitlistWelcome";
describe("waitlist confirmation content", () => {
  it("does not interpolate raw HTML from a signup name", () => { const {html}=waitlistWelcomeEmail({name:'<img src=x onerror=alert(1)>'}); expect(html).not.toContain('<img src=x onerror=alert(1)>'); expect(html).toContain('Salam'); });
  it("does not promise ongoing marketing", () => { const {html}=waitlistWelcomeEmail({name:"Test"}); expect(html).toContain("does not subscribe you to ongoing marketing"); expect(html).not.toContain("launch new collections"); });
});
