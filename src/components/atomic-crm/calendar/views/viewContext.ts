export type ViewContext = {
  zone: string;
  locale: string;
  colors: Record<string, string>;
};

export const timeText = (ms: number, { zone, locale }: ViewContext): string =>
  new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(ms);
