// Friendly names for "Continue to <App>" on the sign-in pages.

const BY_HOST: [RegExp, string][] = [
  [/^home(-staging)?\.lifesmartfinance\.com$/, "LifeSmart Home"],
  [/^(staging\.)?financial-quiz\.lifesmartfinance\.com$/, "Financial Quiz"],
  [/^networthtool(-staging)?\.lifesmartfinance\.com$/, "Net Worth Tool"],
  [/^spzero(-staging)?\.lifesmartfinance\.com$/, "SPZero"],
  [/^cafe(-staging)?\.lifesmartfinance\.com$/, "Keep the Cafe Open"],
  [/^(www\.|staging\.)?lifesmart\.live$/, "Buzzer"],
  [/^buzzer\.lifesmartfinance\.com$/, "Buzzer"],
];

const BY_CLIENT: [RegExp, string][] = [
  [/^buzzer(-staging)?$/, "Buzzer"],
  [/^networth(-staging)?$/, "Net Worth Tool"],
  [/^spzero(-staging)?$/, "SPZero"],
];

/** "Net Worth Tool" for a redirect URL or OIDC client id we know, else null. */
export function appNameFor(
  redirect: string | null | undefined,
  clientId?: string | null,
): string | null {
  if (clientId) {
    for (const [re, name] of BY_CLIENT) if (re.test(clientId)) return name;
  }
  if (!redirect) return null;
  try {
    const host = new URL(redirect).hostname.toLowerCase();
    for (const [re, name] of BY_HOST) if (re.test(host)) return name;
  } catch {
    // not a URL
  }
  return null;
}
