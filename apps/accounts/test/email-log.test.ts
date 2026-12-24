import { describe, expect, it } from "vitest";
import {
  shouldUpdateEmailStatus,
  statusFromResendEvent,
  templateFromSubject,
  verifyResendWebhook,
} from "../src/email";

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

describe("email log helpers", () => {
  it("maps subjects and Resend events", () => {
    expect(templateFromSubject("You're invited to LifeSmart")).toBe("invite");
    expect(templateFromSubject("name@school.org asked for a new invite")).toBe("invite_request");
    expect(templateFromSubject("Confirm your LifeSmart email")).toBe("verification");
    expect(templateFromSubject("Reset your LifeSmart password")).toBe("password_reset");
    expect(statusFromResendEvent("email.delivered")).toBe("delivered");
    expect(statusFromResendEvent("bounced")).toBe("bounced");
  });

  it("does not let an earlier event overwrite a later delivery status", () => {
    expect(shouldUpdateEmailStatus("sent", "delivered")).toBe(true);
    expect(shouldUpdateEmailStatus("delivered", "sent")).toBe(false);
    expect(shouldUpdateEmailStatus("delivered", "bounced")).toBe(true);
    expect(shouldUpdateEmailStatus("bounced", "delivered")).toBe(false);
  });

  it("accepts a valid Svix webhook signature and rejects a bad one", async () => {
    const keyBytes = new Uint8Array(32).map((_, i) => i + 1);
    let raw = "";
    for (const b of keyBytes) raw += String.fromCharCode(b);
    const secret = `whsec_${btoa(raw)}`;
    const id = "msg_1";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ type: "email.delivered", data: { email_id: "re_1" } });
    const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = b64(new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, signed)));
    const headers = new Headers({
      "svix-id": id,
      "svix-timestamp": timestamp,
      "svix-signature": `v1,${sig}`,
    });
    expect(await verifyResendWebhook(secret, headers, body)).toBe(true);
    headers.set("svix-signature", "v1,AAAAAAAAAAAAAAAAAAAAAA==");
    expect(await verifyResendWebhook(secret, headers, body)).toBe(false);
  });
});
