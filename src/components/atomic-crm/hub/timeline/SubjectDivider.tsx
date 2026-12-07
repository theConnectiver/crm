/** The subject, as a small heading, shown only when it changes (R-H4). */
export const SubjectDivider = ({ subject }: { subject: string }) => (
  <h2
    title={subject}
    className="truncate px-1 pt-2 text-xs font-medium tracking-wide text-muted-foreground"
  >
    {subject}
  </h2>
);
