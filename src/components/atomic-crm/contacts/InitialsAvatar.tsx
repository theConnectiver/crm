import { initials } from "./contactName";

/** Round initials badge; decorative, the name is always written beside it. */
export const InitialsAvatar = ({
  name,
  size = 32,
}: {
  name: string;
  size?: number;
}) => (
  <span
    aria-hidden="true"
    data-slot="avatar"
    style={{ width: size, height: size, fontSize: size > 40 ? 18 : 12 }}
    className="inline-flex flex-none items-center justify-center rounded-full bg-brand-soft text-brand-strong font-semibold"
  >
    {initials(name)}
  </span>
);
