/** Staff profile fields, kept separate from the permission role (admin / user). */

export const EMPLOYEE_TYPES = [
  "intern",
  "full-time",
  "part-time",
  "fractional",
  "contractor",
] as const;

export type EmployeeType = (typeof EMPLOYEE_TYPES)[number];

export const EMPLOYEE_TYPE_LABELS: Record<EmployeeType, string> = {
  intern: "Intern",
  "full-time": "Full-time",
  "part-time": "Part-time",
  fractional: "Fractional",
  contractor: "Contractor",
};

export interface StaffProfile {
  jobTitle: string | null;
  employeeType: EmployeeType | null;
}

export function isEmployeeType(value: string): value is EmployeeType {
  return (EMPLOYEE_TYPES as readonly string[]).includes(value);
}

export function parseEmployeeType(value: unknown): EmployeeType | null | undefined {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const v = value.trim().toLowerCase();
  return isEmployeeType(v) ? v : undefined;
}

export function parseJobTitle(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== "string") return undefined;
  const v = value.trim().slice(0, 120);
  return v || null;
}

export function staffSummary(profile: StaffProfile): string {
  const title = profile.jobTitle?.trim() || "";
  const type = profile.employeeType ? EMPLOYEE_TYPE_LABELS[profile.employeeType] : "";
  return [title, type].filter(Boolean).join(" · ");
}
