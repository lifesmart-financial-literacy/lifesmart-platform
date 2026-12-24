import { AnimateIcon } from "@animate-ui/react/icons";
import { useEffect, useState, type ReactNode } from "react";

import { BadgeCheck } from "@/components/animate-ui/icons/badge-check";
import { Bell } from "@/components/animate-ui/icons/bell";
import { Blocks } from "@/components/animate-ui/icons/blocks";
import { Bookmark } from "@/components/animate-ui/icons/bookmark";
import { CircleCheckBig } from "@/components/animate-ui/icons/circle-check-big";
import { CircleUserRound } from "@/components/animate-ui/icons/circle-user-round";
import { Clock } from "@/components/animate-ui/icons/clock";
import { Fingerprint } from "@/components/animate-ui/icons/fingerprint";
import { Folder } from "@/components/animate-ui/icons/folder";
import { GalleryVerticalEnd } from "@/components/animate-ui/icons/gallery-vertical-end";
import { Globe } from "@/components/animate-ui/icons/globe";
import { House } from "@/components/animate-ui/icons/house";
import { KeyRound } from "@/components/animate-ui/icons/key-round";
import { Layers } from "@/components/animate-ui/icons/layers";
import { Loader } from "@/components/animate-ui/icons/loader";
import { Lock } from "@/components/animate-ui/icons/lock";
import { LockKeyhole } from "@/components/animate-ui/icons/lock-keyhole";
import { LogIn } from "@/components/animate-ui/icons/log-in";
import { LogOut } from "@/components/animate-ui/icons/log-out";
import { Mail } from "@/components/animate-ui/icons/mail";
import { MailCheck } from "@/components/animate-ui/icons/mail-check";
import { Paintbrush } from "@/components/animate-ui/icons/paintbrush";
import { PanelTop } from "@/components/animate-ui/icons/panel-top";
import { Power } from "@/components/animate-ui/icons/power";
import { Settings } from "@/components/animate-ui/icons/settings";
import { ShieldCheck } from "@/components/animate-ui/icons/shield-check";
import { Smartphone } from "@/components/animate-ui/icons/smartphone";
import { Sparkles } from "@/components/animate-ui/icons/sparkles";
import { TriangleAlert } from "@/components/animate-ui/icons/triangle-alert";
import { UserCog } from "@/components/animate-ui/icons/user-cog";
import { UserRound } from "@/components/animate-ui/icons/user-round";
import { Wallet } from "@/components/animate-ui/icons/wallet";
import { Wifi } from "@/components/animate-ui/icons/wifi";
import { BlurFade } from "@/components/blur-fade";
import { Badge } from "@/components/ui/badge";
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
import { applyTheme, themeMode } from "@/lib/theme";
import { cn } from "@/lib/utils";

function canOpenAdmin(permissions: readonly string[]): boolean {
  if (permissions.includes("*") || permissions.includes("accounts.roles.manage")) return true;
  return permissions.some((key) => key.startsWith("accounts."));
}

function RailLink({
  href,
  active,
  icon,
  children,
}: {
  href: string;
  active?: boolean;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <AnimateIcon animateOnHover asChild>
      <a
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-10 items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold",
          active
            ? "bg-white/20 text-rail-foreground"
            : "text-rail-muted hover:bg-white/10 hover:text-rail-foreground",
        )}
      >
        {icon}
        {children}
      </a>
    </AnimateIcon>
  );
}

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <AnimateIcon animateOnHover asChild>
      <span className="inline-flex items-center gap-1.5 rounded-md border bg-background/70 px-2.5 py-1 text-sm text-muted-foreground">
        {icon}
        {children}
      </span>
    </AnimateIcon>
  );
}

const JOBS: Record<string, string> = {
  intern: "Intern",
  "full-time": "Full-time",
  "part-time": "Part-time",
  fractional: "Fractional",
  contractor: "Contractor",
};

export function App() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [apps, setApps] = useState<LinkedApp[]>([]);
  const [sessions, setSessions] = useState<AuthSessionRow[]>([]);
  const [currentId, setCurrentId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{
    title: string;
    body: string;
    confirmLabel: string;
    run: () => void;
  } | null>(null);

  useEffect(() => {
    applyTheme("system");
  }, []);

  useEffect(() => {
    if (!confirm) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setConfirm(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm]);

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
        applyTheme(themeMode(nextProfile.theme));
        setApps(nextApps);
        setSessions(
          [...nextSessions.sessions].sort(
            (a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime(),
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
        (a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime(),
      ),
    );
    setCurrentId(next.currentId);
  }

  async function signOut() {
    await postJson("/api/auth/sign-out");
    window.location.assign("/sign-in");
  }

  function signOutEverywhere() {
    setConfirm({
      title: "Sign out everywhere",
      body: "Sign out of LifeSmart on every device, including this one?",
      confirmLabel: "Sign out",
      run: () => {
        setConfirm(null);
        void postJson("/api/auth/revoke-sessions").finally(() => {
          window.location.assign("/sign-in");
        });
      },
    });
  }

  async function revoke(id: string) {
    const res = await postJson("/api/me/sessions/revoke", { id });
    if (!res.ok) throw new Error("Could not sign out that device.");
    const body = (await res.json().catch(() => ({}))) as { current?: boolean };
    if (body.current) {
      window.location.assign("/sign-in");
      return;
    }
    await refreshSessions();
  }

  const user = session?.user;
  const admin = canOpenAdmin(session?.permissions ?? []);
  const verified = profile?.email_verified ?? user?.emailVerified;

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="flex items-center justify-between gap-4 bg-rail px-4 py-3 text-rail-foreground md:flex-col md:items-stretch md:justify-start md:px-3 md:py-5">
        <AnimateIcon animateOnHover asChild>
          <a
            href="/"
            className="flex items-center gap-2 font-ui text-lg font-semibold tracking-tight"
          >
            <GalleryVerticalEnd size={18} />
            LifeSmart
          </a>
        </AnimateIcon>
        <nav className="flex gap-1 md:mt-6 md:flex-col">
          <RailLink href="/" active icon={<House size={18} />}>
            Account
          </RailLink>
          <RailLink href="/profile" icon={<UserRound size={18} />}>
            Profile
          </RailLink>
          {admin ? (
            <RailLink href="/admin" icon={<ShieldCheck size={18} />}>
              Admin
            </RailLink>
          ) : null}
        </nav>
      </aside>
      <main className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
        {!session && !error ? (
          <div className="grid min-h-64 place-items-center text-muted-foreground">
            <Loader animate loop size={28} />
            <span className="sr-only">Loading your account</span>
          </div>
        ) : null}
        {error ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-warn">
                <TriangleAlert size={20} animate />
                Something went wrong
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">{error}</p>
            </CardContent>
          </Card>
        ) : null}
        {session && !session.authenticated ? (
          <BlurFade>
            <Card className="beam max-w-md">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles size={22} animateOnView />
                  Sign in to LifeSmart
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="mb-4 flex items-start gap-2 text-sm text-muted-foreground">
                  <Fingerprint size={18} className="mt-0.5 shrink-0" />
                  Your account, sessions, and staff tools open after you sign in.
                </p>
                <AnimateIcon animateOnHover asChild>
                  <a
                    className="inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-4 font-ui text-sm font-semibold text-primary-foreground"
                    href="/sign-in"
                  >
                    <LogIn size={18} />
                    Sign in
                  </a>
                </AnimateIcon>
              </CardContent>
            </Card>
          </BlurFade>
        ) : null}
        {user ? (
          <div className="grid gap-4">
            <BlurFade>
              <Card className="beam">
                <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5">
                  <div className="flex items-center gap-4">
                    <AnimateIcon animateOnHover>
                      {profile?.picture ? (
                        <img
                          src={profile.picture}
                          alt=""
                          width={72}
                          height={72}
                          className="size-16 rounded-xl object-cover ring-1 ring-border"
                        />
                      ) : (
                        <CircleUserRound size={72} />
                      )}
                    </AnimateIcon>
                    <div>
                      <h1 className="font-ui text-2xl font-semibold tracking-tight">
                        {profile?.display_name || user.name}
                      </h1>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Fact icon={verified ? <MailCheck size={16} /> : <Mail size={16} />}>
                          {user.email}
                        </Fact>
                        {profile?.job_title ? (
                          <Fact icon={<Wallet size={16} />}>{profile.job_title}</Fact>
                        ) : null}
                        {profile?.employee_type ? (
                          <Fact icon={<UserCog size={16} />}>
                            {JOBS[profile.employee_type] ?? profile.employee_type}
                          </Fact>
                        ) : null}
                        {profile?.organisation ? (
                          <Fact icon={<Globe size={16} />}>{profile.organisation}</Fact>
                        ) : null}
                        {profile?.timezone ? (
                          <Fact icon={<Clock size={16} />}>{profile.timezone}</Fact>
                        ) : null}
                        <Fact icon={<Paintbrush size={16} />}>
                          {profile?.theme === "light"
                            ? "Light"
                            : profile?.theme === "dark"
                              ? "Dark"
                              : "Match system"}
                        </Fact>
                        {profile?.notify_email?.product ? (
                          <Fact icon={<Bell size={16} />}>Product email</Fact>
                        ) : null}
                        {profile?.notify_email?.security ? (
                          <Fact icon={<LockKeyhole size={16} />}>Security email</Fact>
                        ) : null}
                        {verified ? (
                          <Fact icon={<BadgeCheck size={16} />}>Email confirmed</Fact>
                        ) : null}
                      </div>
                      {session.roles && session.roles.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {session.roles.map((role) => (
                            <Badge key={role.id}>
                              <Bookmark size={12} />
                              {role.name}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <AnimateIcon animateOnHover asChild>
                      <a
                        href="/profile"
                        className="inline-flex min-h-10 items-center gap-2 rounded-md border bg-card px-4 text-sm font-ui font-semibold"
                      >
                        <Settings size={16} />
                        Edit profile
                      </a>
                    </AnimateIcon>
                    <AnimateIcon animateOnHover asChild>
                      <Button variant="outline" onClick={() => void signOut()}>
                        <LogOut size={16} />
                        Sign out
                      </Button>
                    </AnimateIcon>
                  </div>
                </CardContent>
              </Card>
            </BlurFade>

            <div className="grid gap-4 lg:grid-cols-2">
              <BlurFade delay={0.05}>
                <Card className="h-full">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Layers size={20} animateOnView />
                      Apps
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {apps.length === 0 ? (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Folder size={16} />
                        No connected apps yet.
                      </p>
                    ) : (
                      <ul className="grid gap-2">
                        {apps.map((app) => (
                          <li key={app.id}>
                            <AnimateIcon animateOnHover asChild>
                              <div className="flex items-center justify-between gap-3 rounded-md border bg-background/60 px-3 py-2 text-sm">
                                <span className="flex items-center gap-2 font-semibold">
                                  <Blocks size={16} />
                                  {app.name}
                                </span>
                                <Badge>
                                  {app.kind === "oidc" ? (
                                    <KeyRound size={12} />
                                  ) : (
                                    <Wifi size={12} />
                                  )}
                                  {app.kind === "oidc" ? "Sign-in" : "Firebase"}
                                </Badge>
                              </div>
                            </AnimateIcon>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </BlurFade>

              <BlurFade delay={0.1}>
                <Card className="h-full">
                  <CardHeader className="flex flex-row items-center justify-between gap-3">
                    <CardTitle className="flex items-center gap-2">
                      <Lock size={20} animateOnView />
                      Where you're signed in
                    </CardTitle>
                    <AnimateIcon animateOnHover asChild>
                      <Button variant="outline" size="sm" onClick={signOutEverywhere}>
                        <Power size={14} />
                        Sign out everywhere
                      </Button>
                    </AnimateIcon>
                  </CardHeader>
                  <CardContent>
                    <ul className="grid gap-3">
                      {sessions.map((row) => {
                        const here = row.current || row.id === currentId;
                        return (
                          <li
                            key={row.id}
                            className="flex items-center justify-between gap-3 text-sm"
                          >
                            <AnimateIcon animateOnHover asChild>
                              <span className="flex items-center gap-2">
                                {row.deviceKind === "laptop" ? (
                                  <PanelTop size={18} />
                                ) : (
                                  <Smartphone size={18} />
                                )}
                                <span>
                                  {row.deviceLabel}
                                  <span className="mt-0.5 block text-muted-foreground">
                                    {row.lastActiveLabel} · {row.location}
                                  </span>
                                </span>
                              </span>
                            </AnimateIcon>
                            {here ? (
                              <Badge>
                                <CircleCheckBig size={12} />
                                This device
                              </Badge>
                            ) : (
                              <AnimateIcon animateOnHover asChild>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => void revoke(row.id)}
                                >
                                  <LogOut size={14} />
                                  Sign out
                                </Button>
                              </AnimateIcon>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </CardContent>
                </Card>
              </BlurFade>
            </div>
          </div>
        ) : null}
      </main>
      {confirm ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-rail/45 p-4"
          onClick={() => setConfirm(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            className="w-full max-w-md rounded-xl border bg-card p-5 text-card-foreground shadow-card"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="confirm-title" className="font-ui text-lg font-semibold tracking-tight">
              {confirm.title}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">{confirm.body}</p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirm(null)}>
                Cancel
              </Button>
              <Button onClick={confirm.run}>{confirm.confirmLabel}</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
