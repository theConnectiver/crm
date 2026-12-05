const toWord = (word: string): string =>
  word.charAt(0).toUpperCase() + word.slice(1);

/**
 * A CRM user is stored with an e-mail only. The name shown to people is the
 * part before the "@", split on dots, underscores and dashes, each word
 * capitalised ("marie.dupont@x.fr" -> "Marie Dupont"). An address with no
 * usable local part is shown as is.
 */
export const ownerDisplayName = (user: { email: string }): string => {
  const words = (user.email.split("@")[0] ?? "")
    .split(/[._-]+/)
    .filter((word) => word.length > 0);
  return words.length > 0 ? words.map(toWord).join(" ") : user.email;
};
