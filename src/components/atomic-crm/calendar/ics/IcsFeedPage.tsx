import { Navigate } from "react-router";

/**
 * The old address of the calendar subscription. The subscription now lives in
 * the "Abonnement à l'agenda" tab of the Appareils screen, so this route only
 * forwards there (bookmarks and links keep working).
 */
export const IcsFeedPage = () => <Navigate to="/devices?tab=ics" replace />;

IcsFeedPage.path = "/calendar-feed";
