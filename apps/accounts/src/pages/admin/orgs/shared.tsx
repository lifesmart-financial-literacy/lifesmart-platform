import { m } from "../../../i18n";
import { Badge, type Option } from "../../../ui/kit";
import { ORG_ROLE_LABELS } from "../../../ui/layout";

export interface OrgRow {
  id: string;
  slug: string;
  name: string;
  kind: string;
  status: "active" | "suspended";
  parentId: string | null;
  signupPolicy: string;
  country: string | null;
  notes: string | null;
  memberCount: number;
  domainCount: number;
  createdAt: string;
}

export interface Entitlement {
  toolId: string;
  toolName: string;
  status: string;
  seats: number | null;
  startsAt: string | null;
  endsAt: string | null;
  graceDays?: number;
  restricted?: boolean;
  billed?: boolean;
}

export interface OrgFull extends OrgRow {
  domains: {
    domain: string;
    verifiedAt: string | null;
    verifiedBy: string | null;
    token: string | null;
  }[];
  entitlements: Entitlement[];
  members: {
    userId: string;
    email: string;
    name: string | null;
    role: string;
    createdAt: string;
  }[];
  children: { id: string; name: string; kind: string }[];
  invites: { id: string; email: string; name: string | null; role: string; expiresAt: string }[];
}

export interface Tool {
  id: string;
  name: string;
}

export const KIND_LABELS: Record<string, string> = {
  internal: "LifeSmart",
  school: m("School"),
  trust: m("Trust"),
  business: m("Business"),
  charity: m("Charity"),
  partner: m("Partner"),
};

export const KINDS: Option[] = Object.entries(KIND_LABELS)
  .filter(([value]) => value !== "internal")
  .map(([value, label]) => ({ value, label }));

export const POLICIES: Option[] = [
  { value: "invite", label: "Only people who are invited" },
  { value: "domain", label: "Anyone with one of its email domains" },
];

export const ROLES: Option[] = Object.entries(ORG_ROLE_LABELS).map(([value, label]) => ({
  value,
  label,
}));

export const COUNTRIES = [
  { value: "", label: "Not set" },
  { value: "GB", label: "United Kingdom" },
  { value: "IE", label: "Ireland" },
  { value: "AE", label: "United Arab Emirates" },
  { value: "US", label: "United States" },
];

export const TOOL_STATUS: Option[] = [
  { value: "active", label: "On" },
  { value: "trial", label: "Trial" },
  { value: "paused", label: "Paused" },
];

export const StatusBadge = ({ status }: { status: string }) => (
  <Badge tone={status === "active" ? "ok" : "danger"}>
    {status === "active" ? "Active" : "Suspended"}
  </Badge>
);
