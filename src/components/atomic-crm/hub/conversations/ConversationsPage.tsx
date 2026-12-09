import { ConversationList } from "./ConversationList";

export const CONVERSATIONS_PATH = "/conversations";

export const ConversationsPage = () => <ConversationList />;

ConversationsPage.path = CONVERSATIONS_PATH;
