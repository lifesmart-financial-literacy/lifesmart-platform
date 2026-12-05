import { LogOut } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  loadApps,
  loadProfile,
  loadSession,
  loadSessions,
  postJson,
  type AuthSessionRow,
  type LinkedApp,
  type PublicProfile,
  type SessionResponse,
} from "@/lib/api";
import { deviceLabel, signedInLabel } from "@/lib/utils";

function canOpenAdmin(permissions: readonly string[]): boolean {
  if (permissions.includes("*") || permissions.includes("accounts.roles.manage")) return true;
  return permissions.some((key) => key.startsWith("accounts."));
}

export function App() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [apps, setApps] = useState<LinkedApp[]>([]);
  const [sessions, setSessions] = useState<AuthSessionRow[]>([]);
  const [currentId, setCurrentId] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    loadSession(ac.signal)
      .then(async (next) => {
        setSession(next);
        if (!next.authenticated) return;
        const [nextProfile, nextApps, nextSessions] = await Promise.all([
          loadProfile(ac.signal),
          loadApps(ac.signal),
          loadSessions(ac.signal),
        ]);
        setProfile(nextProfile);
        setApps(nextApps);
        setSessions(
          [...nextSessions.sessions].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
          ),
        );
        setCurrentId(nextSessions.currentId);
      })
      .catch((cause: unknown) => {
        if (ac.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Couldn't load your account.");
      });
    return () => ac.abort();
  }, []);

  async function refreshSessions() {
    const next = await loadSessions();
    setSessions(
      [...next.sessions].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      ),
    );
    setCurrentId(next.currentId);
  }

  async function signOut() {
    await postJson("/api/auth/sign-out");
    window.location.assign("/sign-in");
  }

  async function signOutEverywhere() {
    if (!window.confirm("Sign out of LifeSmart on every device, including this one?")) return;
    await postJson("/api/auth/revoke-sessions");
    window.location.assign("/sign-in");
  }

  async function revoke(token: string) {
    await postJson("/api/auth/revoke-session", { token });
    await refreshSessions();
  }

  const user = session?.user;
  const admin = canOpenAdmin(session?.permissions ?? []);

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="flex items-center justify-between gap-4 bg-rail px-4 py-3 text-rail-foreground md:flex-col md:items-stretch md:justify-start md:px-3 md:py-5">
        <a href="/" className="font-ui text-lg font-semibold tracking-tight">
          LifeSmart
        </a>
        <nav className="flex gap-1 md:mt-6 md:flex-col">
          <a className="rounded-md bg-white/10 px-3 py-2 text-sm font-semibold" href="/">
            Account
          </a>
          <a className="rounded-md px-3 py-2 text-sm text-rail-muted hover:bg-white/10 hover:text-rail-foreground" href="/profile">
            Profile
          </a>
          {admin ? (
            <a className="rounded-md px-3 py-2 text-sm text-rail-muted hover:bg-white/10 hover:text-rail-foreground" href="/admin">
              Admin
            </a>
          ) : null}
        </nav>
      </aside>
      <main className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
        {!session && !error ? <p className="text-muted-foreground">Loading your account.</p> : null}
        {error ? <p className="text-warn">{error}</p> : null}
        {session && !session.authenticated ? (
          <Card>
            <CardHeader>
              <CardTitle>Sign in to LifeSmart</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-4 text-sm text-muted-foreground">
                Your account, sessions, and staff tools open after you sign in.
              </p>
              <a
                className="inline-flex min-h-10 items-center rounded-md bg-primary px-4 font-ui text-sm font-semibold text-primary-foreground"
                href="/sign-in"
              >
                Sign in
              </a>
            </CardContent>
          </Card>
        ) : null}
        {user ? (
          <div className="grid gap-4">
            <header className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                {profile?.picture ? (
                  <img
                    src={profile.picture}
                    alt=""
                    width={64}
                    height={64}
                    className="size-16 rounded-xl object-cover"
                  />
                ) : null}
                <div>
                  <h1 className="font-ui text-2xl font-semibold tracking-tight">
                    {profile?.display_name || user.name}
                  </h1>
                  <p className="text-sm text-muted-foreground">{user.email}</p>
                  {profile?.job_title ? (
                    <p className="text-sm text-muted-foreground">{profile.job_title}</p>
                  ) : null}
                </div>
              </div>
              <Button variant="outline" onClick={() => void signOut()}>
                <LogOut aria-hidden="true" />
                Sign out
              </Button>
            </header>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Apps</CardTitle>
                </CardHeader>
                <CardContent>
                  {apps.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No connected apps yet.</p>
                  ) : (
                    <ul className="grid gap-2">
                      {apps.map((app) => (
                        <li key={app.id} className="flex items-center justify-between gap-3 text-sm">
                          <span className="font-semibold">{app.name}</span>
                          <span className="text-muted-foreground">{app.kind === "oidc" ? "Sign-in" : "Firebase"}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-3">
                  <CardTitle>Where you're signed in</CardTitle>
                  <Button variant="outline" size="sm" onClick={() => void signOutEverywhere()}>
                    Sign out everywhere
                  </Button>
                </CardHeader>
                <CardContent>
                  <ul className="grid gap-3">
                    {sessions.map((row) => (
                      <li key={row.id} className="flex items-center justify-between gap-3 text-sm">
                        <span>
                          {deviceLabel(row.userAgent)}
                          <span className="mt-0.5 block text-muted-foreground">{signedInLabel(row.createdAt)}</span>
                        </span>
                        {row.id === currentId ? (
                          <span className="rounded-sm bg-accent px-2 py-1 text-xs font-semibold">This device</span>
                        ) : (
                          <Button variant="outline" size="sm" onClick={() => void revoke(row.token)}>
                            Sign out
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
