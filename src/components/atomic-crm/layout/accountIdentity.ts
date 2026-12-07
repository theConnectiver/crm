/** What the sidebar footer shows about the signed-in account. */
export type AccountIdentity = {
  name: string;
  email: string;
  /** The part of the e-mail address after the "@", shown under the brand. */
  domain: string;
};

type IdentityLike = {
  id?: unknown;
  fullName?: string;
  email?: unknown;
};

const asEmail = (value: unknown): string =>
  typeof value === "string" && value.includes("@") ? value : "";

/** "camille.martin@x.fr" -> "Camille Martin": a readable name when the server only knows the address. */
const nameFromEmail = (email: string): string =>
  email
    .split("@")[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

export const accountIdentity = (
  identity: IdentityLike | undefined,
): AccountIdentity => {
  const email = asEmail(identity?.email) || asEmail(identity?.id);
  return {
    name:
      identity?.fullName && identity.fullName !== email
        ? identity.fullName
        : nameFromEmail(email) || email,
    email,
    domain: email.split("@")[1] ?? "",
  };
};
