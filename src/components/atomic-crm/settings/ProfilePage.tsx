import { Navigate } from "react-router";

/** The profile is the first tab of Réglages; the old address leads there. */
export const ProfilePage = () => (
  <Navigate to="/settings?tab=profile" replace />
);
ProfilePage.path = "/profile";
