import { hashInviteToken, newInviteToken } from "../access";

/** A secret for a link, and the only form of it that is ever stored. */
export async function newLinkToken(): Promise<{ token: string; hash: string }> {
  const token = newInviteToken();
  return { token, hash: await hashInviteToken(token) };
}
export const hashLinkToken = hashInviteToken;

export function sixDigits(): string {
  // 2^32 is not a multiple of a million, but the bias is under one in four thousand.
  const [n] = crypto.getRandomValues(new Uint32Array(1));
  return String(n! % 1_000_000).padStart(6, "0");
}
