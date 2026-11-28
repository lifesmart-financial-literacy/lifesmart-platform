/**
 * Household / partner view maths — single-account tagging (no shared login in v1).
 */

export type OwnershipScope = "mine" | "joint" | "partner";

export const OWNERSHIP_SCOPES: readonly OwnershipScope[] = ["mine", "joint", "partner"];

export interface ScopedLineItem {
  value: number;
  ownershipScope: OwnershipScope;
}

export function sumScopedAssets(items: ScopedLineItem[]): number {
  return items.reduce((s, i) => s + Math.max(0, i.value), 0);
}

export function netWorthForScopes(
  assets: ScopedLineItem[],
  debts: ScopedLineItem[],
  scopes: readonly OwnershipScope[],
): number {
  const scopeSet = new Set(scopes);
  const a = assets
    .filter((i) => scopeSet.has(i.ownershipScope))
    .reduce((s, i) => s + Math.max(0, i.value), 0);
  const d = debts
    .filter((i) => scopeSet.has(i.ownershipScope))
    .reduce((s, i) => s + Math.max(0, i.value), 0);
  return a - d;
}

export interface HouseholdNetWorthSummary {
  soloNetWorth: number;
  jointNetWorth: number;
  partnerNetWorth: number;
  combinedNetWorth: number;
  hasPartnerLines: boolean;
}

export function summarizeHouseholdNetWorth(
  assets: ScopedLineItem[],
  debts: ScopedLineItem[],
  partnerEstimate: number,
  householdEnabled: boolean,
): HouseholdNetWorthSummary {
  if (!householdEnabled) {
    const all = netWorthForScopes(assets, debts, OWNERSHIP_SCOPES);
    return {
      soloNetWorth: all,
      jointNetWorth: 0,
      partnerNetWorth: 0,
      combinedNetWorth: all,
      hasPartnerLines: false,
    };
  }

  const soloNetWorth = netWorthForScopes(assets, debts, ["mine"]);
  const jointNetWorth = netWorthForScopes(assets, debts, ["joint"]);
  const partnerLines = netWorthForScopes(assets, debts, ["partner"]);
  const hasPartnerLines =
    assets.some((a) => a.ownershipScope === "partner") ||
    debts.some((d) => d.ownershipScope === "partner");
  const partnerNetWorth = hasPartnerLines ? partnerLines : Math.max(0, partnerEstimate);
  const combinedNetWorth = soloNetWorth + jointNetWorth + partnerNetWorth;

  return {
    soloNetWorth,
    jointNetWorth,
    partnerNetWorth,
    combinedNetWorth,
    hasPartnerLines,
  };
}
