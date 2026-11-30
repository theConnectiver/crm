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

export const accountIdentity = (
  identity: IdentityLike | undefined,
): AccountIdentity => {
  const email = asEmail(identity?.email) || asEmail(identity?.id);
  return {
    name: identity?.fullName ?? email,
    email,
    domain: email.split("@")[1] ?? "",
  };
};
