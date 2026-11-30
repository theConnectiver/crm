import { type ReactNode } from "react";

export const MobileContent = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto max-w-screen-xl">{children}</div>
);
