import { describe, expect, it } from "vitest";
import {
  actionLabel,
  exactTimeUk,
  personLabel,
  relativeTimeUk,
  statusLabel,
  statusTone,
} from "../src/labels";

describe("action and status labels", () => {
  it("maps known audit actions, including Humza's examples", () => {
    expect(actionLabel("override.deleted")).toBe("Override removed");
    expect(actionLabel("override.set")).toBe("Override added");
    expect(actionLabel("invite.created")).toBe("Invite sent");
    expect(actionLabel("invite.staff-set")).toBe("Staff details updated");
    expect(actionLabel("roles.updated")).toBe("Roles updated");
    expect(actionLabel("session.revoked")).toBe("Session signed out");
  });

  it("maps email statuses from dotted or underscored codes", () => {
    expect(statusLabel("Delivery_delayed")).toBe("Delayed");
    expect(statusLabel("delivery.delayed")).toBe("Delayed");
    expect(statusLabel("delivered")).toBe("Delivered");
    expect(statusLabel("bounced")).toBe("Bounced");
    expect(statusTone("delivery_delayed")).toBe("delayed");
    expect(statusTone("bounced")).toBe("bounced");
    expect(statusTone("failed")).toBe("bounced");
    expect(statusTone("sent")).toBe("sent");
    expect(statusTone("delivered")).toBe("delivered");
  });

  it("title-cases unknown codes", () => {
    expect(actionLabel("widget.synced")).toBe("Widget Synced");
    expect(statusLabel("awaiting_retry")).toBe("Awaiting Retry");
  });

  it("prefers a known name and falls back to email, with CLI and system handling", () => {
    const dir = [{ email: "humza@lifesmart.test", name: "Humza Butt" }];
    expect(personLabel("humza@lifesmart.test", dir)).toBe("Humza Butt");
    expect(personLabel("unknown@lifesmart.test", dir)).toBe("unknown@lifesmart.test");
    expect(personLabel("cli:box")).toBe("CLI (box)");
    expect(personLabel("system")).toBe("System");
    expect(personLabel(null)).toBe("System");
    const byId = [{ id: "9jExuGJVAAA", email: "mobile@lifesmart.test", name: "Mobile Test" }];
    expect(personLabel("9jExuGJVAAA", byId)).toBe("Mobile Test");
  });
});

describe("UK relative times", () => {
  it("uses 5m ago, Yesterday, and an exact UK timestamp", () => {
    const now = new Date("2026-12-01T14:10:00Z");
    expect(relativeTimeUk("2026-12-01T14:05:00Z", now)).toBe("5m ago");
    expect(relativeTimeUk("2026-11-30T18:00:00Z", now)).toBe("Yesterday");
    expect(exactTimeUk("2026-12-01T14:05:00Z")).toBe("Tue, 1 Dec 2026, 14:05");
  });
});
