import { useTranslate } from "ra-core";

import { IconActionLink } from "../misc/IconAction";

/**
 * The first impression of an empty account: one invitation and the three
 * actions that fill it. Each action is one icon button with its tooltip.
 */
export const WelcomePanel = () => {
  const translate = useTranslate();
  return (
    <section
      aria-labelledby="home-welcome"
      data-testid="home-welcome"
      className="relative overflow-hidden rounded-2xl border border-border/60 bg-card p-8 shadow-sm max-md:p-5"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-brand/10 blur-3xl"
      />
      <div className="relative flex max-w-xl flex-col gap-3">
        <h2
          id="home-welcome"
          className="text-xl font-semibold tracking-tight text-balance"
        >
          {translate("crm.home.welcome_title")}
        </h2>
        <p className="text-base text-muted-foreground text-pretty">
          {translate("crm.home.welcome_body")}
        </p>
        <div
          role="group"
          aria-label={translate("crm.home.welcome_actions")}
          className="mt-2 flex items-center gap-2"
        >
          <IconActionLink
            action="newContact"
            variant="default"
            to="/contacts/create"
            label={translate("crm.shell.new_contact")}
            className="size-11 shadow-sm"
          />
          <IconActionLink
            action="newCompany"
            variant="outline"
            to="/companies/create"
            label={translate("crm.shell.new_company")}
            className="size-11"
          />
          <IconActionLink
            action="newDeal"
            variant="outline"
            to="/deals/create"
            label={translate("crm.shell.new_deal")}
            className="size-11"
          />
        </div>
      </div>
    </section>
  );
};
