import { wordedMail } from "./email-wording";
import type { AccessStore, Invite } from "./access";
import { hashInviteToken, inviteStatus, inviteUrl, newInviteToken, normalizeEmail } from "./access";
import type { Env } from "./env";
import { emailEnabled, sendAndLogMail, sendAndLogRenderedMail } from "./email";
import {
  accountsUrlFromEnv,
  adminInviteAcceptedMail,
  DEFAULT_ONBOARDING_SETTINGS,
  inviteNeedsReminder,
  inviteReminderMail,
  inviteTtlSeconds,
  renderWelcomeMail,
  shouldSweepReminders,
  type OnboardingSettings,
} from "./onboarding";

function defaultSettings(): OnboardingSettings {
  return {
    ...DEFAULT_ONBOARDING_SETTINGS,
    resourceLinks: [...DEFAULT_ONBOARDING_SETTINGS.resourceLinks],
  };
}

/** Safe defaults when the settings table is missing mid-deploy. */
async function settingsOrDefault(access: AccessStore): Promise<OnboardingSettings> {
  try {
    return await access.getOnboardingSettings();
  } catch {
    return defaultSettings();
  }
}

/** How long an invitation works: its own length, or the one set for everyone. */
export async function resolveInviteTtlSeconds(
  access: AccessStore,
  days?: number | null,
): Promise<number> {
  if (days) return days * 86400;
  return inviteTtlSeconds(await settingsOrDefault(access));
}

/**
 * After an invited sign-up: welcome email to the new user, and optional admin pings.
 * Never throws into the auth hook.
 */
export async function afterInvitedSignup(
  env: Env,
  access: AccessStore,
  fetchImpl: typeof fetch,
  input: {
    userId: string;
    email: string;
    name: string | null;
    acceptedInviteIds: string[];
  },
): Promise<void> {
  if (!input.acceptedInviteIds.length) return;
  if (!emailEnabled(env)) return;
  try {
    const settings = await settingsOrDefault(access);
    const effective = await access.effectivePermissions(input.userId, { email: input.email });
    const roleNames = effective.roles.map((r) => r.name);
    const accountsUrl = accountsUrlFromEnv(env);

    if (settings.welcomeEmail && effective.principal === "external" && effective.org) {
      await sendAndLogMail(
        env,
        wordedMail("org_welcome", {
          to: input.email,
          url: accountsUrl,
          organisationId: effective.org.id,
          vars: {
            name: input.name || "there",
            organisation: effective.organisationName ?? "your organisation",
          },
        }),
        fetchImpl,
        access,
        { userId: input.userId, via: "welcome", inviteIds: input.acceptedInviteIds },
      );
    } else if (settings.welcomeEmail) {
      const mail = renderWelcomeMail({
        to: input.email,
        name: input.name,
        roleNames,
        permissions: effective.permissions,
        resourceLinks: settings.resourceLinks,
        accountsUrl,
      });
      await sendAndLogRenderedMail(env, mail, fetchImpl, access, {
        userId: input.userId,
        via: "welcome",
        inviteIds: input.acceptedInviteIds,
      });
    }

    if (settings.adminNotification) {
      const admins = (await access.listAdminEmails()).filter(
        (e) => normalizeEmail(e) !== normalizeEmail(input.email),
      );
      for (const to of admins) {
        try {
          await sendAndLogMail(
            env,
            adminInviteAcceptedMail({
              to,
              inviteeEmail: input.email,
              inviteeName: input.name,
              accountsUrl,
            }),
            fetchImpl,
            access,
            { userId: input.userId, via: "invite_accepted_admin" },
          );
        } catch {
          // One admin failing must not block the others.
        }
      }
    }
  } catch {
    // Onboarding mail must never fail account creation.
  }
}

export async function sendTestWelcomeEmail(
  env: Env,
  access: AccessStore,
  fetchImpl: typeof fetch,
  user: { id: string; email: string; name: string | null },
): Promise<void> {
  const settings = await settingsOrDefault(access);
  const effective = await access.effectivePermissions(user.id, { email: user.email });
  const mail = renderWelcomeMail({
    to: user.email,
    name: user.name,
    roleNames: effective.roles.map((r) => r.name),
    permissions: effective.permissions,
    resourceLinks: settings.resourceLinks,
    accountsUrl: accountsUrlFromEnv(env),
    test: true,
  });
  await sendAndLogRenderedMail(env, mail, fetchImpl, access, {
    userId: user.id,
    via: "welcome_test",
  });
}

/**
 * Opportunistic pending-invite reminders. Refreshes the invite token (same as resend)
 * so the emailed link works. Cooldown is stored on onboarding_settings.
 */
export async function maybeSendInviteReminders(
  env: Env,
  access: AccessStore,
  fetchImpl: typeof fetch,
  opts?: { force?: boolean; actorEmail?: string | null },
): Promise<{ sent: number; skipped: boolean }> {
  if (!emailEnabled(env)) return { sent: 0, skipped: true };
  let settings: OnboardingSettings;
  try {
    settings = await access.getOnboardingSettings();
  } catch {
    return { sent: 0, skipped: true };
  }
  if (!settings.inviteReminders) return { sent: 0, skipped: true };
  if (!opts?.force && !shouldSweepReminders(settings)) return { sent: 0, skipped: true };

  try {
    await access.markReminderSweep(new Date());
  } catch {
    return { sent: 0, skipped: true };
  }

  const invites = await access.listInvites(200);
  const pending = invites.filter((i) => inviteStatus(i) === "pending" && inviteNeedsReminder(i));
  let sent = 0;
  for (const invite of pending.slice(0, 20)) {
    try {
      if (await sendOneReminder(env, access, fetchImpl, invite, opts?.actorEmail ?? null))
        sent += 1;
    } catch {
      // Keep going through the batch.
    }
  }
  return { sent, skipped: false };
}

async function sendOneReminder(
  env: Env,
  access: AccessStore,
  fetchImpl: typeof fetch,
  invite: Invite,
  actorEmail: string | null,
): Promise<boolean> {
  // Before the link is replaced, or the one they already have would stop working for nothing.
  const choice = await access.wantsEmail?.(invite.email, "invites", invite.id);
  if (choice?.wanted === false || (await access.isSuppressed?.(invite.email))) return false;
  const token = newInviteToken();
  const ttl = await resolveInviteTtlSeconds(access, invite.validDays);
  const refreshed = await access.refreshInvite(
    invite.id,
    await hashInviteToken(token),
    new Date(Date.now() + ttl * 1000),
  );
  if (!refreshed) return false;
  await access.markInviteReminded(invite.id);
  const daysLeft = Math.max(0, (refreshed.expiresAt.getTime() - Date.now()) / 86400000);
  await sendAndLogMail(
    env,
    inviteReminderMail({
      to: invite.email,
      name: invite.name,
      inviter: actorEmail || "LifeSmart",
      url: inviteUrl(env, token),
      daysLeft,
      organisationId: refreshed.organisationId,
    }),
    fetchImpl,
    access,
    { inviteId: invite.id, via: "invite_reminder" },
  );
  await access.audit({
    actorId: null,
    actorEmail: actorEmail,
    action: "invite.reminded",
    target: invite.email,
    detail: { inviteId: invite.id },
  });
  return true;
}
