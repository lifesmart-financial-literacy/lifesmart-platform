import { Badge, type Option, type Tone } from "../../../ui/kit";
import { EMPLOYEE_TYPE_OPTIONS } from "../../../staff";
import type { SecurityEvent } from "../../../account/events";
import { statusLabel } from "../../../labels";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  jobTitle: string | null;
  employeeType: string | null;
  organisation: string | null;
  roleIds: string[];
  roles: { id: string; name: string }[];
  accessLevel: string | null;
  owner: boolean;
  alwaysOwner: boolean;
  permissions: string[];
  permissionsClaim: string[];
  overrides: { permission: string; effect: string; reason: string | null }[];
  disabled: boolean;
  emailVerified: boolean;
  createdAt: string;
  lastActiveAt?: string | null;
}

export interface Level {
  id: string;
  name: string;
  summary: string;
  assignable: boolean;
}

export interface Role {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  memberCount?: number;
}

export interface Catalogue {
  id: string;
  label: string;
  permissions: { key: string; label: string; description: string; sensitive: boolean }[];
}

export const levelOptions = (levels: Level[], none: string): Option[] => [
  { value: "", label: none },
  ...levels.map((l) => ({ value: l.id, label: l.name, disabled: !l.assignable })),
];

export const typeLabel = (value: string | null) =>
  EMPLOYEE_TYPE_OPTIONS.find((o) => o.value === value)?.label ?? value;

export function StatusBadge({ user }: { user: Pick<AdminUser, "disabled" | "emailVerified"> }) {
  if (user.disabled) return <Badge tone="danger">Disabled</Badge>;
  if (!user.emailVerified) return <Badge tone="warn">Email not confirmed</Badge>;
  return <Badge tone="ok">Active</Badge>;
}

// ---- One person

export interface SupportInfo {
  signIn: {
    password: boolean;
    google: boolean;
    microsoft: boolean;
    totp: boolean;
    passkeys: number;
    trustedDevices: number;
  };
  lifecycle: {
    state: "active" | "leaving" | "suspended" | "offboarded";
    reason: string | null;
    leavesAt: string | null;
    offboardedAt: string | null;
  };
  events: SecurityEvent[];
  failures: {
    at: string;
    method: string;
    reason: string | null;
    country: string | null;
    device: string | null;
  }[];
  emails: { id: string; subject: string; status: string; error: string | null; sentAt: string }[];
  organisations: { id: string; name: string; status: string; role: string }[];
  apps: { clientId: string; name: string }[];
  requests: { id: string; topic: string; status: string; createdAt: string }[];
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  target: string | null;
  detail: Record<string, unknown> | null;
  ip: string | null;
  requestId?: string | null;
  createdAt: string;
}

export function EmailBadge({ status }: { status: string }) {
  const tone: Tone = /bounce|fail|complain|suppress/i.test(status)
    ? "danger"
    : /delay/i.test(status)
      ? "warn"
      : /deliver|open|click/i.test(status)
        ? "ok"
        : "neutral";
  return <Badge tone={tone}>{statusLabel(status)}</Badge>;
}
