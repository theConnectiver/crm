import { Home, SearchX } from "lucide-react";
import { LinkBase, Translate, useAuthenticated } from "ra-core";
import { buttonVariants } from "@/components/ui/button";
import { Loading } from "@/components/admin/loading";

/**
 * Fallback page displayed when no route matches the current URL.
 */
export const NotFound = () => {
  const { isPending } = useAuthenticated();
  if (isPending) {
    return <Loading />;
  }
  return (
    <div className="flex min-h-[50vh] flex-1 flex-col items-center justify-center gap-2 text-center">
      <SearchX className="h-16 w-16 text-muted-foreground" />
      <h1 className="text-2xl font-semibold">
        <Translate i18nKey="crm.not_found.title" />
      </h1>
      <p className="max-w-xl text-muted-foreground">
        <Translate i18nKey="crm.not_found.message" />
      </p>
      <LinkBase to="/" className={buttonVariants({ className: "mt-3" })}>
        <Home />
        <Translate i18nKey="crm.not_found.back" />
      </LinkBase>
    </div>
  );
};
