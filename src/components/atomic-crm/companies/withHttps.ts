/** Adds https:// before the website when the person typed none. */
export const withHttps = <T extends { website?: string }>(values: T): T =>
  values.website && !values.website.startsWith("http")
    ? { ...values, website: `https://${values.website}` }
    : values;
