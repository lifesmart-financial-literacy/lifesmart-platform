import { describe, expect, it } from "vitest";
import { actionLabel, exactTimeUk, relativeTimeUk, statusLabel } from "../src/labels";
import { Time } from "../src/ui/kit";

describe("action and status labels", () => {
  it("maps known audit actions, including Humza's examples", () => {
    expect(actionLabel("override.deleted")).toBe("Exception removed");
    expect(actionLabel("override.set")).toBe("Exception added");
    expect(actionLabel("invite.created")).toBe("Invitation sent");
    expect(actionLabel("invite.staff-set")).toBe("Staff details updated");
    expect(actionLabel("roles.updated")).toBe("Roles updated");
    expect(actionLabel("session.revoked")).toBe("Session signed out");
  });

  it("maps email statuses from dotted or underscored codes", () => {
    expect(statusLabel("Delivery_delayed")).toBe("Delayed");
    expect(statusLabel("delivery.delayed")).toBe("Delayed");
    expect(statusLabel("delivered")).toBe("Delivered");
    expect(statusLabel("bounced")).toBe("Bounced");
  });

  it("title-cases unknown codes", () => {
    expect(actionLabel("widget.synced")).toBe("Widget Synced");
    expect(statusLabel("awaiting_retry")).toBe("Awaiting Retry");
  });
});

describe("UK relative times", () => {
  it("uses 5m ago, Yesterday, and an exact UK timestamp", () => {
    const now = new Date("2026-12-01T14:10:00Z");
    expect(relativeTimeUk("2026-12-01T14:05:00Z", now)).toBe("5m ago");
    expect(relativeTimeUk("2026-11-30T18:00:00Z", now)).toBe("Yesterday");
    expect(exactTimeUk("2026-12-01T14:05:00Z")).toBe("Tue, 1 Dec 2026, 14:05");
  });

  it("has a small letter in the middle of a sentence", () => {
    const now = new Date();
    expect(String(Time({ at: now }))).toContain(">Just now<");
    expect(String(Time({ at: now, inline: true }))).toContain(">just now<");
    expect(String(Time({ at: null, inline: true }))).toContain(">never<");
  });
});
