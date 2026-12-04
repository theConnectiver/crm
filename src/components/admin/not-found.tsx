import { SearchX } from "lucide-react";
import { Translate, useAuthenticated, useTranslate } from "ra-core";
import { Link } from "react-router";
import { CONTACTS_MODULE_PATH } from "@/components/atomic-crm/contactsModule/route";
import { Loading } from "@/components/admin/loading";

const LINKS = [
  { key: "contacts", to: CONTACTS_MODULE_PATH },
  { key: "deals", to: "/deals" },
  { key: "home", to: "/" },
] as const;

/**
 * Fallback page displayed when no route matches the current URL. Three links
 * lead back into the app: Contacts, Affaires and Accueil (44 px tall).
 */
export const NotFound = () => {
  const translate = useTranslate();
  const { isPending } = useAuthenticated();
  if (isPending) {
    return <Loading />;
  }
  return (
    <div className="flex min-h-[50vh] flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
      <SearchX className="h-16 w-16 text-muted-foreground" />
      <h1 className="text-2xl font-semibold">
        <Translate i18nKey="crm.not_found.title" />
      </h1>
      <p className="max-w-xl text-muted-foreground">
        <Translate i18nKey="crm.not_found.message" />
      </p>
      <nav className="mt-3 flex flex-wrap justify-center gap-2">
        {LINKS.map(({ key, to }) => (
          <Link
            key={key}
            to={to}
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-border px-4 text-sm font-medium hover:bg-accent"
          >
            {translate(`crm.not_found.links.${key}`)}
          </Link>
        ))}
      </nav>
    </div>
  );
};
