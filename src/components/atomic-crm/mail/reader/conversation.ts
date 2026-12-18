import type { ReaderAddress } from "./readerApi";

/** True when one of the addresses is one of our identities (case-insensitive). */
export const isOwn = (
  from: readonly ReaderAddress[],
  identities: readonly { email: string }[],
): boolean => {
  const own = new Set(identities.map((i) => i.email.trim().toLowerCase()));
  return from.some((a) => own.has(a.email.trim().toLowerCase()));
};
