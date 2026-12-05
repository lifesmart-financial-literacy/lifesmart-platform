export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
  emailVerified: boolean;
}

export interface SessionResponse {
  authenticated: boolean;
  user: SessionUser | null;
  expiresAt: string | null;
  permissions?: string[];
  roles?: { id: string; name: string }[];
}

export interface PublicProfile {
  id: string;
  email: string;
  display_name: string;
  picture: string;
  job_title: string | null;
  employee_type: string | null;
  organisation: string | null;
  timezone: string | null;
  email_verified?: boolean;
  theme?: "system" | "light" | "dark";
  notify_email?: { product: boolean; security: boolean };
}

export interface LinkedApp {
  id: string;
  name: string;
  kind: "oidc" | "firebase";
}

export interface AuthSessionRow {
  id: string;
  token: string;
  userAgent?: string | null;
  createdAt: string;
}

async function read<T>(res: Response): Promise<T> {
  if (!res.ok) throw new ApiError("The accounts service did not respond.", res.status);
  return (await res.json()) as T;
}

export async function loadSession(signal?: AbortSignal): Promise<SessionResponse> {
  const res = await fetch("/api/session", {
    credentials: "include",
    signal,
    headers: { accept: "application/json" },
  });
  if (res.status === 401) return { authenticated: false, user: null, expiresAt: null };
  return read<SessionResponse>(res);
}

export async function loadProfile(signal?: AbortSignal): Promise<PublicProfile> {
  const body = await read<{ profile: PublicProfile }>(
    await fetch("/api/profile/me", { credentials: "include", signal }),
  );
  return body.profile;
}

export async function loadApps(signal?: AbortSignal): Promise<LinkedApp[]> {
  const body = await read<{ apps: LinkedApp[] }>(
    await fetch("/api/me/apps", { credentials: "include", signal }),
  );
  return body.apps;
}

export async function loadSessions(signal?: AbortSignal): Promise<{
  sessions: AuthSessionRow[];
  currentId: string;
}> {
  const [listRes, currentRes] = await Promise.all([
    fetch("/api/auth/list-sessions", { credentials: "include", signal }),
    fetch("/api/auth/get-session", { credentials: "include", signal }),
  ]);
  const sessions = listRes.ok ? ((await listRes.json()) as AuthSessionRow[]) : [];
  const current = currentRes.ok ? ((await currentRes.json()) as { session?: { id?: string } }) : {};
  return { sessions, currentId: current.session?.id ?? "" };
}

export async function postJson(path: string, body: unknown = {}): Promise<Response> {
  return fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
}
