/** "Acme Industries" -> "AI"; "Acme" -> "A". At most two letters. */
export const getCompanyInitials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
