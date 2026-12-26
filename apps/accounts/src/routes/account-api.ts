import { exportAsPage } from "../account/export-page";
import { copyLinkWorks, emailCopyLink, recordAnalyticsChoice } from "../account/privacy";
import { CHOICES, isChoice, saveChoices, whoseChoices } from "../email-choices";
import { askToDelete, keepAccount } from "../governance/deletion";
import { languagesOn, rememberLanguage } from "../i18n/choose";
import { t } from "../i18n";
import { wordedMail } from "../email-wording";
import { inviteForToken, isEmail, normalizeEmail } from "../access";
import { rememberActiveOrg } from "../active-org";
import { exportPerson } from "../account/export";
import type { EventType } from "../account/events";
import { recordEvent } from "../account/events";
import {
  cancelOwnEmailChange,
  confirmEmailChange,
  startEmailChange,
  stopEmailChange,
} from "../account/email-change";
import {
  finishRecovery,
  recoveryContact,
  requestRecovery,
  startRecovery,
  stopOwnRecovery,
  stopRecovery,
} from "../account/recovery";
import {
  DISPLAY_OPTIONS,
  markSetupFinished,
  parseAccent,
  saveUserSettings,
  type UserSettings,
} from "../account/settings";
import { SUPPORT_TOPICS } from "../account/support";
import {
  emailCode,
  isFresh,
  methodsFor,
  passkeyOptions,
  proveIdentity,
  STEP_UP_REQUIRED,
  takeCode,
} from "../account/step-up";
import { emailEnabled, sendAndLogMail } from "../email";
import { oidcEnabled } from "../auth";
import { revokeConnectedApp } from "../connected-apps";
import { readJson, sameSiteRequest } from "../lib/http";
import type { AuthContext } from "../mfa";
import { forgetTrustedDevices } from "../mfa";
import { clientIp, hitRateLimit, RATE_LIMITS } from "../rate-limit";
import type { RateLimit } from "../rate-limit";
import { deleteSessionById } from "../sessions";
import type { Viewer } from "../viewer";
import type { App, Ctx, Shared } from "./context";

/** JSON endpoints for a person's own account. All need a session and a same-site request. */
export function registerAccountApi(app: App, shared: Shared) {
  const { deps } = shared;

  const parts = (c: Ctx) => ({
    auth: deps.auth(c.env),
    env: c.env,
    sql: deps.sql(c.env),
    access: deps.access(c.env),
    fetch: deps.fetch,
  });
  const refuse = (c: Ctx, status: 400 | 403 | 404 | 429, error: string, message: string) =>
    c.json({ error, message }, status);
  const invalid = (c: Ctx, field: string, message: string) =>
    c.json({ error: "INVALID", field, message }, 400);
  const limited = async (c: Ctx, limit: RateLimit, key: string) => {
    const hit = await hitRateLimit(deps.sql(c.env), limit, key);
    if (hit.ok) return null;
    c.header("retry-after", String(hit.retryAfterSec));
    return refuse(c, 429, "RATE_LIMITED", t("Too many attempts. Wait a while and try again."));
  };

  type Handler = (
    c: Ctx,
    viewer: Viewer,
    body: Record<string, unknown>,
  ) => Response | Promise<Response>;
  /** A signed-in action. `fresh` also asks for a recent proof of identity. */
  const mine = (path: string, handler: Handler, opts: { fresh?: boolean } = {}) =>
    app.post(path, async (c) => {
      c.header("cache-control", "no-store");
      if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
      const viewer = await shared.viewer(c, true);
      if (!viewer) return c.json({ error: "UNAUTHENTICATED" }, 401);
      if (opts.fresh && !(await isFresh(deps.sql(c.env), viewer.session))) {
        return c.json(STEP_UP_REQUIRED, 403);
      }
      return handler(c, viewer, await readJson(c));
    });
  const happened = (c: Ctx, viewer: Viewer, type: EventType, what?: string | null) =>
    recordEvent(parts(c), viewer, type, {
      headers: c.req.raw.headers,
      sessionId: viewer.session.id,
      what,
    });

  // Confirm it is you.
  app.get("/api/me/step-up", async (c) => {
    c.header("cache-control", "no-store");
    const viewer = await shared.viewer(c, true);
    if (!viewer) return c.json({ error: "UNAUTHENTICATED" }, 401);
    return c.json({ methods: await methodsFor(viewer.auth, c.env, viewer.id) });
  });
  mine("/api/me/step-up/passkey", async (c, viewer) =>
    c.json(await passkeyOptions(viewer.auth, c.env, deps.sql(c.env), viewer.id)),
  );
  mine("/api/me/step-up", async (c, viewer, body) => {
    if (body.method === "send-code") {
      const { email } = await methodsFor(viewer.auth, c.env, viewer.id);
      if (!email) return refuse(c, 400, "METHOD_UNAVAILABLE", t("Choose another way to confirm."));
      const slow = await limited(c, RATE_LIMITS.securityCodeUser, viewer.id);
      if (slow) return slow;
      await emailCode(parts(c), viewer, viewer.email, "email", "Use it to confirm it is you.");
      return c.json({ ok: true });
    }
    const slow = await limited(c, RATE_LIMITS.stepUpUser, viewer.id);
    if (slow) return slow;
    const result = await proveIdentity(
      parts(c),
      c.req.raw.headers,
      { id: viewer.session.id, userId: viewer.id },
      body,
    );
    return result.ok ? c.json({ ok: true }) : refuse(c, 400, result.error, result.message);
  });

  // Password for someone who has only used Google or a passkey.
  mine(
    "/api/me/password",
    async (c, viewer, body) => {
      const headers = new Headers(c.req.raw.headers);
      headers.set("content-type", "application/json");
      headers.delete("content-length");
      try {
        await viewer.auth.api.setPassword({
          body: { newPassword: String(body.newPassword ?? "") },
          headers,
        });
      } catch (error) {
        const problem = (error as { body?: Record<string, unknown> }).body ?? {};
        return c.json({ error: "INVALID", field: "newPassword", ...problem }, 400);
      }
      await happened(c, viewer, "password_changed");
      return c.json({ ok: true });
    },
    { fresh: true },
  );

  // Email address.
  mine(
    "/api/me/email",
    async (c, viewer, body) => {
      if (!emailEnabled(c.env)) return refuse(c, 400, "EMAIL_OFF", t("Email is not set up here."));
      const email = normalizeEmail(String(body.newEmail ?? ""));
      if (!isEmail(email)) return invalid(c, "newEmail", t("Enter a valid email address."));
      if (email === normalizeEmail(viewer.email)) {
        return invalid(c, "newEmail", t("That is already your email address."));
      }
      const slow = await limited(c, RATE_LIMITS.emailChangeUser, viewer.id);
      if (slow) return slow;
      await startEmailChange(parts(c), viewer, email, c.req.raw.headers);
      return c.json({ ok: true });
    },
    { fresh: true },
  );
  mine("/api/me/email/cancel", async (c, viewer) => {
    const cancelled = await cancelOwnEmailChange(parts(c), viewer, c.req.raw.headers);
    return cancelled
      ? c.json({ ok: true })
      : refuse(c, 404, "NOT_FOUND", t("There is no change waiting."));
  });

  // Links from emails. The page asks first, so a mail scanner opening the link changes nothing.
  const fromLink = (
    path: string,
    run: (c: Ctx, token: string) => Promise<Record<string, unknown> | false | null>,
  ) =>
    app.post(path, async (c) => {
      c.header("cache-control", "no-store");
      if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
      const slow = await limited(c, RATE_LIMITS.recoveryIp, clientIp(c.req.raw.headers));
      if (slow) return slow;
      const { token } = await readJson<{ token?: unknown }>(c);
      const result = await run(c, typeof token === "string" ? token : "");
      return result
        ? c.json({ ok: true, ...result })
        : refuse(c, 400, "INVALID_TOKEN", t("This link has expired or was already used."));
    });
  fromLink("/api/email-change/confirm", (c, token) =>
    confirmEmailChange(parts(c), token, c.req.raw.headers),
  );
  fromLink("/api/email-change/stop", (c, token) =>
    stopEmailChange(parts(c), token, c.req.raw.headers),
  );
  fromLink("/api/recovery/start", async (c, token) => {
    const started = await startRecovery(parts(c), token, c.req.raw.headers);
    return started && { readyAt: started.readyAt.toISOString() };
  });
  fromLink("/api/recovery/stop", async (c, token) =>
    (await stopRecovery(parts(c), token, c.req.raw.headers)) ? {} : null,
  );
  fromLink("/api/recovery/finish", (c, token) =>
    finishRecovery(parts(c), token, c.req.raw.headers),
  );
  app.post("/api/recovery", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const slow = await limited(c, RATE_LIMITS.recoveryIp, clientIp(c.req.raw.headers));
    if (slow) return slow;
    const { email } = await readJson<{ email?: unknown }>(c);
    if (typeof email !== "string" || !isEmail(email)) {
      return invalid(c, "email", t("Enter a valid email address."));
    }
    const perEmail = await hitRateLimit(deps.sql(c.env), RATE_LIMITS.recoveryEmail, email);
    if (perEmail.ok) await requestRecovery(parts(c), email);
    return c.json({ ok: true });
  });
  mine("/api/me/recovery/stop", async (c, viewer) =>
    (await stopOwnRecovery(parts(c), viewer, c.req.raw.headers))
      ? c.json({ ok: true })
      : refuse(c, 404, "NOT_FOUND", t("No recovery is under way.")),
  );

  // Recovery email: another mailbox that hears about, and can start, account recovery.
  mine(
    "/api/me/recovery-email",
    async (c, viewer, body) => {
      const email = normalizeEmail(String(body.recoveryEmail ?? ""));
      if (!isEmail(email)) return invalid(c, "recoveryEmail", t("Enter a valid email address."));
      if (email === normalizeEmail(viewer.email)) {
        return invalid(c, "recoveryEmail", t("Use a different address from your sign-in email."));
      }
      const slow = await limited(c, RATE_LIMITS.securityCodeUser, viewer.id);
      if (slow) return slow;
      await deps.sql(c.env).query(
        `INSERT INTO recovery_contact (user_id, email) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE
           SET email = EXCLUDED.email, verified_at = NULL, created_at = now()`,
        [viewer.id, email],
      );
      await emailCode(
        parts(c),
        viewer,
        email,
        "recovery-email",
        "Enter it on the LifeSmart security page to use this address for account recovery.",
      );
      return c.json({ ok: true });
    },
    { fresh: true },
  );
  mine("/api/me/recovery-email/verify", async (c, viewer, body) => {
    const slow = await limited(c, RATE_LIMITS.stepUpUser, viewer.id);
    if (slow) return slow;
    const sql = deps.sql(c.env);
    if (!(await takeCode(sql, viewer.id, "recovery-email", String(body.code ?? "")))) {
      return invalid(c, "code", t("That code did not work. Check it, or send a new one."));
    }
    await sql.query(`UPDATE recovery_contact SET verified_at = now() WHERE user_id = $1`, [
      viewer.id,
    ]);
    await happened(c, viewer, "recovery_email_set", (await recoveryContact(sql, viewer.id))?.email);
    return c.json({ ok: true });
  });
  mine(
    "/api/me/recovery-email/remove",
    async (c, viewer) => {
      await deps.sql(c.env).query(`DELETE FROM recovery_contact WHERE user_id = $1`, [viewer.id]);
      await happened(c, viewer, "recovery_email_set", "Removed");
      return c.json({ ok: true });
    },
    { fresh: true },
  );

  // Passkeys and devices.
  mine("/api/me/passkeys/rename", async (c, viewer, body) => {
    const name = String(body.name ?? "")
      .trim()
      .slice(0, 60);
    if (!name) return invalid(c, "name", t("Enter a name."));
    const [row] = await deps
      .sql(c.env)
      .query(`UPDATE passkey SET name = $3 WHERE id = $1 AND user_id = $2 RETURNING id`, [
        String(body.id ?? ""),
        viewer.id,
        name,
      ]);
    return row ? c.json({ ok: true }) : refuse(c, 404, "NOT_FOUND", t("That passkey is gone."));
  });
  mine("/api/me/sessions/rename", async (c, viewer, body) => {
    const name = String(body.name ?? "")
      .trim()
      .slice(0, 60);
    const [row] = await deps
      .sql(c.env)
      .query(`UPDATE "session" SET device_name = $3 WHERE id = $1 AND user_id = $2 RETURNING id`, [
        String(body.id ?? ""),
        viewer.id,
        name || null,
      ]);
    return row
      ? c.json({ ok: true })
      : refuse(c, 404, "NOT_FOUND", t("That device is signed out."));
  });
  mine("/api/me/trusted-devices/forget", async (c, viewer) => {
    const count = await forgetTrustedDevices(
      (await viewer.auth.$context) as AuthContext,
      viewer.id,
    );
    if (count) await happened(c, viewer, "trust_cleared");
    return c.json({ ok: true, count });
  });

  mine("/api/me/sessions/revoke", async (c, viewer, body) => {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) return refuse(c, 400, "INVALID", t("Choose a device to sign out."));
    const row = viewer.sessions.find((s) => s.id === id);
    if (!row) return refuse(c, 404, "NOT_FOUND", t("That device is already signed out."));
    if (!(await deleteSessionById(viewer.adapter, id))) {
      return c.json({ error: "REVOKE_FAILED", message: t("Could not sign out that device.") }, 500);
    }
    await happened(c, viewer, "device_signed_out", row.deviceName);
    return c.json({ ok: true, current: id === viewer.session.id });
  });
  mine("/api/me/sessions/revoke-others", async (c, viewer) => {
    let count = 0;
    for (const row of viewer.sessions) {
      if (row.id === viewer.session.id) continue;
      if (await deleteSessionById(viewer.adapter, row.id)) count += 1;
    }
    if (count) await happened(c, viewer, "others_signed_out");
    return c.json({ ok: true, count });
  });
  mine("/api/me/connected-apps/revoke", async (c, viewer, body) => {
    if (!oidcEnabled(c.env)) return c.json({ error: "OIDC_DISABLED" }, 404);
    const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
    const result = await revokeConnectedApp(viewer.auth, viewer.id, clientId);
    if (!result) return refuse(c, 404, "NOT_FOUND", t("That app is not connected."));
    await deps.access(c.env).audit({
      actorId: viewer.id,
      actorEmail: viewer.email,
      action: "account.app.revoked",
      target: clientId,
      detail: { ...result },
    });
    await happened(c, viewer, "app_revoked", typeof body.name === "string" ? body.name : clientId);
    return c.json({ ok: true, ...result });
  });

  // Display settings and first-run setup.
  mine("/api/me/display", async (c, viewer, body) => {
    for (const [key, allowed] of Object.entries(DISPLAY_OPTIONS)) {
      if (body[key] !== undefined && !(allowed as readonly string[]).includes(String(body[key]))) {
        return invalid(c, key, t("Choose one of the options."));
      }
    }
    if (body.language !== undefined) {
      const language = languagesOn(c.env).find((code) => code === body.language);
      if (!language) return invalid(c, "language", t("Choose one of the options."));
      rememberLanguage(c, language);
    }
    if (body.accent !== undefined && parseAccent(body.accent) === undefined) {
      return invalid(c, "accent", t("Enter a colour like #14616e."));
    }
    const patch: Partial<
      Pick<UserSettings, "textSize" | "contrast" | "motion" | "language" | "accent">
    > = {
      ...(body.textSize !== undefined ? { textSize: String(body.textSize) } : {}),
      ...(body.contrast !== undefined ? { contrast: String(body.contrast) } : {}),
      ...(body.motion !== undefined ? { motion: String(body.motion) } : {}),
      ...(body.language !== undefined ? { language: String(body.language) } : {}),
      ...(body.accent !== undefined ? { accent: parseAccent(body.accent) ?? null } : {}),
    };
    await saveUserSettings(deps.sql(c.env), viewer.id, patch);
    return c.json({ ok: true });
  });
  mine("/api/me/setup/finish", async (c, viewer) => {
    await markSetupFinished(deps.sql(c.env), viewer.id);
    return c.json({ ok: true });
  });

  // Someone who already has an account accepts an invitation to another organisation.
  mine("/api/me/invites/accept", async (c, viewer, body) => {
    const access = deps.access(c.env);
    const token = typeof body.token === "string" ? body.token : "";
    // A link proves they can read the mailbox. Without one, the address must be confirmed.
    const invite = token
      ? await inviteForToken(access, token)
      : viewer.emailVerified
        ? await access.findPendingInviteByEmail(normalizeEmail(viewer.email))
        : null;
    if (!invite || (body.id && invite.id !== body.id)) {
      return refuse(
        c,
        404,
        "INVITE_INVALID",
        t("This invitation has expired or was already used."),
      );
    }
    if (invite.email !== normalizeEmail(viewer.email)) {
      return refuse(c, 403, "WRONG_ACCOUNT", t`This invitation is for ${invite.email}.`);
    }
    if (invite.principal === "external" && viewer.principal === "employee") {
      return refuse(
        c,
        400,
        "EMPLOYEE_ACCOUNT",
        t(
          "LifeSmart staff accounts cannot join an organisation. Ask to be invited with another address.",
        ),
      );
    }
    const [accepted] = await access.acceptInvites(invite.email, viewer.id, invite.id);
    if (!accepted) {
      return refuse(c, 404, "INVITE_INVALID", t("This invitation was already used."));
    }
    if (invite.organisationId) {
      await access.orgs.setActive(viewer.id, invite.organisationId, viewer.session.id);
      rememberActiveOrg(c, invite.organisationId);
    }
    await access.audit({
      actorId: viewer.id,
      actorEmail: viewer.email,
      action: "invite.accepted",
      target: invite.email,
      detail: { inviteId: invite.id, organisationId: invite.organisationId, existing: true },
    });
    return c.json({ ok: true });
  });
  mine("/api/me/invites/decline", async (c, viewer, body) => {
    const access = deps.access(c.env);
    const invite = await access.findPendingInviteByEmail(normalizeEmail(viewer.email));
    if (!invite || invite.id !== body.id) {
      return refuse(c, 404, "INVITE_INVALID", t("This invitation has gone."));
    }
    await access.revokeInvite(invite.id);
    await access.audit({
      actorId: viewer.id,
      actorEmail: viewer.email,
      action: "invite.declined",
      target: invite.email,
      detail: { inviteId: invite.id, organisationId: invite.organisationId },
    });
    return c.json({ ok: true });
  });

  // Their data and their questions.
  mine("/api/me/export", async (c, viewer, body) => {
    const slow = await limited(c, RATE_LIMITS.exportUser, viewer.id);
    if (slow) return slow;
    const sql = deps.sql(c.env);
    // A link from their inbox proves as much as a code sent to it would.
    if (
      !(await copyLinkWorks(sql, viewer.id, body.token)) &&
      !(await isFresh(sql, viewer.session))
    ) {
      return c.json(STEP_UP_REQUIRED, 403);
    }
    const file = await exportPerson(viewer.auth, sql, viewer.id);
    await deps.access(c.env).audit({
      actorId: viewer.id,
      actorEmail: viewer.email,
      action: "account.exported",
      target: viewer.id,
      detail: null,
    });
    await happened(c, viewer, "data_exported");
    return body.format === "page"
      ? c.json({ filename: "lifesmart-account.html", type: "text/html", file: exportAsPage(file!) })
      : c.json({ filename: "lifesmart-account.json", file });
  });
  mine("/api/me/export/email", async (c, viewer) => {
    const slow = await limited(c, RATE_LIMITS.exportUser, viewer.id);
    if (slow) return slow;
    return (await emailCopyLink(parts(c), viewer))
      ? c.json({ ok: true })
      : refuse(c, 404, "NO_EMAIL", t("Email is not set up here. Download the file instead."));
  });
  mine("/api/me/analytics-choice", async (c, viewer, body) => {
    if (typeof body.allowed !== "boolean") return c.json({ error: "INVALID" }, 400);
    await recordAnalyticsChoice(deps.sql(c.env), viewer.id, body.allowed);
    return c.json({ ok: true });
  });

  // Deleting the account, and changing their mind.
  mine(
    "/api/me/delete",
    async (c, viewer, body) => {
      if (body.confirm !== "DELETE") return invalid(c, "confirm", t("Type DELETE in capitals."));
      const result = await askToDelete(parts(c), viewer, c.req.raw.headers);
      return "code" in result
        ? c.json({ error: result.code, message: result.message }, 409)
        : c.json({ ok: true, ...result });
    },
    { fresh: true },
  );
  mine("/api/me/keep", async (c, viewer) =>
    (await keepAccount(parts(c), { userId: viewer.id }, c.req.raw.headers))
      ? c.json({ ok: true })
      : refuse(c, 404, "NOT_FOUND", t("It is too late to stop this. Contact LifeSmart.")),
  );
  fromLink("/api/account/keep", async (c, token) =>
    (await keepAccount(parts(c), { token }, c.req.raw.headers)) ? {} : null,
  );

  // Which emails they get, from the link at the foot of one.
  app.post("/api/emails", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const slow = await limited(c, RATE_LIMITS.recoveryIp, clientIp(c.req.raw.headers));
    if (slow) return slow;
    const body = await readJson(c);
    const who = await whoseChoices(c.env, String(body.token ?? ""));
    if (!who) return refuse(c, 400, "INVALID_TOKEN", t("This link does not work."));
    const picked = CHOICES.filter((choice) => typeof body[choice] === "boolean");
    await saveChoices(
      deps.sql(c.env),
      who,
      Object.fromEntries(picked.map((choice) => [choice, body[choice] as boolean])),
    );
    return c.json({ ok: true });
  });
  // The unsubscribe button in Gmail and others. They send no origin, and the link is the proof.
  app.post("/api/emails/stop", async (c) => {
    c.header("cache-control", "no-store");
    const slow = await limited(c, RATE_LIMITS.unsubscribeIp, clientIp(c.req.raw.headers));
    if (slow) return slow;
    const who = await whoseChoices(c.env, c.req.query("token") ?? "");
    const choice = c.req.query("stop");
    if (!who || !isChoice(choice)) return c.json({ error: "INVALID_TOKEN" }, 400);
    await saveChoices(deps.sql(c.env), who, { [choice]: false });
    return c.json({ ok: true });
  });
  mine("/api/me/support", async (c, viewer, body) => {
    const topic = SUPPORT_TOPICS.find((t) => t.value === body.topic);
    const message = String(body.message ?? "").trim();
    if (!topic) return invalid(c, "topic", t("Choose what this is about."));
    if (message.length < 10) return invalid(c, "message", t("Tell us a little more."));
    const slow = await limited(c, RATE_LIMITS.supportUser, viewer.id);
    if (slow) return slow;
    const id = crypto.randomUUID();
    const text = (v: unknown, max: number) =>
      typeof v === "string" && v ? v.slice(0, max) : undefined;
    // Enough to find the problem, nothing that identifies anyone else or grants access.
    const context = {
      page: text(body.page, 200)?.split("?")[0],
      errorCode: text(body.errorCode, 80),
      reference: text(body.reference, 80),
      browser: text(c.req.header("user-agent"), 300),
      organisation: viewer.org?.name,
    };
    await deps.sql(c.env).query(
      `INSERT INTO support_request (id, user_id, email, topic, message, context)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [id, viewer.id, viewer.email, topic.value, message.slice(0, 4000), JSON.stringify(context)],
    );
    if (emailEnabled(c.env)) {
      const access = deps.access(c.env);
      for (const to of await access.listAdminEmails()) {
        await sendAndLogMail(
          c.env,
          wordedMail("support_request", {
            to,
            url: new URL("/admin/support", c.env.ACCOUNTS_URL).toString(),
            vars: { topic: topic.label, who: viewer.name || viewer.email },
          }),
          deps.fetch,
          access,
          { supportRequestId: id },
        ).catch(() => undefined);
      }
    }
    return c.json({ ok: true, id });
  });
}
