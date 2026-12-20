// Friendly names and launcher metadata for every LifeSmart app.

export interface AppRegistryEntry {
  id: string;
  name: string;
  description: string;
  url: string;
  stagingUrl?: string;
  hosts: RegExp[];
  clients: RegExp[];
}

export const APP_REGISTRY: AppRegistryEntry[] = [
  {
    id: "home",
    name: "LifeSmart Home",
    description: "Tools, lessons and resources.",
    url: "https://home.lifesmartfinance.com",
    stagingUrl: "https://home-staging.lifesmartfinance.com",
    hosts: [/^home(-staging)?\.lifesmartfinance\.com$/],
    clients: [/^home(-staging)?$/],
  },
  {
    id: "buzzer",
    name: "Buzzer",
    description: "Live classroom quizzes and games.",
    url: "https://www.lifesmart.live",
    stagingUrl: "https://staging.lifesmart.live",
    hosts: [/^(www\.|staging\.)?lifesmart\.live$/, /^buzzer\.lifesmartfinance\.com$/],
    clients: [/^buzzer(-staging)?$/],
  },
  {
    id: "networth",
    name: "Net Worth Tool",
    description: "Track assets, debts and net worth.",
    url: "https://networthtool.lifesmartfinance.com",
    stagingUrl: "https://networthtool-staging.lifesmartfinance.com",
    hosts: [/^networthtool(-staging)?\.lifesmartfinance\.com$/],
    clients: [/^networth(-staging)?$/],
  },
  {
    id: "spzero",
    name: "SPZero",
    description: "Spending, saving and budgeting practice.",
    url: "https://spzero.lifesmartfinance.com",
    stagingUrl: "https://spzero-staging.lifesmartfinance.com",
    hosts: [/^spzero(-staging)?\.lifesmartfinance\.com$/],
    clients: [/^spzero(-staging)?$/],
  },
  {
    id: "quiz",
    name: "Financial Quiz",
    description: "Quick financial literacy checks.",
    url: "https://financial-quiz.lifesmartfinance.com",
    stagingUrl: "https://staging.financial-quiz.lifesmartfinance.com",
    hosts: [/^(staging\.)?financial-quiz\.lifesmartfinance\.com$/],
    clients: [/^(financial-)?quiz(-staging)?$/],
  },
  {
    id: "cafe",
    name: "Keep the Cafe Open",
    description: "Run a cafe and balance cash flow.",
    url: "https://cafe.lifesmartfinance.com",
    stagingUrl: "https://cafe-staging.lifesmartfinance.com",
    hosts: [/^cafe(-staging)?\.lifesmartfinance\.com$/],
    clients: [/^cafe(-staging)?$/],
  },
  {
    id: "calculator",
    name: "Calculator",
    description: "Interactive money calculators.",
    url: "https://calculator.lifesmartfinance.com",
    stagingUrl: "https://calculator-staging.lifesmartfinance.com",
    hosts: [/^calculator(-staging)?\.lifesmartfinance\.com$/],
    clients: [/^calculator(-staging)?$/],
  },
];

/** "Net Worth Tool" for a redirect URL or OIDC client id we know, else null. */
export function appNameFor(
  redirect: string | null | undefined,
  clientId?: string | null,
): string | null {
  if (clientId) {
    for (const app of APP_REGISTRY) {
      if (app.clients.some((re) => re.test(clientId))) return app.name;
    }
  }
  if (!redirect) return null;
  try {
    const host = new URL(redirect).hostname.toLowerCase();
    for (const app of APP_REGISTRY) {
      if (app.hosts.some((re) => re.test(host))) return app.name;
    }
  } catch {
    // not a URL
  }
  return null;
}
