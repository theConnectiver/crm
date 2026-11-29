// Images are only rendered when they cannot trigger a request to another host.
// Stored avatar and logo URLs pointing elsewhere (for example an avatar service or a
// favicon service URL imported with old data) fall back to initials.
export const localImageSrc = (src?: string | null): string | undefined => {
  if (!src) return undefined;
  if (src.startsWith("data:") || src.startsWith("blob:")) return src;
  try {
    const base = window.location.origin;
    return new URL(src, base).origin === base ? src : undefined;
  } catch {
    return undefined;
  }
};
