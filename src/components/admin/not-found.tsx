import { History } from "lucide-react";
import { Translate, useAuthenticated } from "ra-core";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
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
    <EmptyState
      className="min-h-[50vh] flex-1"
      title={<Translate i18nKey="ra.page.not_found" />}
      action={
        <Button onClick={goBack}>
          <History />
          <Translate i18nKey="ra.action.back" />
        </Button>
      }
    >
      <Translate i18nKey="ra.message.not_found" />
    </EmptyState>
  );
};

function goBack() {
  window.history.go(-1);
}
