import type { ActionKey } from "../misc/actionIcons";
import { MAIL_MODULE_PATH } from "../mail/route";

export type PrimaryAction = { icon: ActionKey; labelKey: string } & (
  { kind: "link"; to: string } | { kind: "new-task" } | { kind: "new-tag" }
);

/**
 * The one primary button of the top bar, which depends on the screen. Only the
 * list screens have one: on a detail or create page the page itself carries
 * the action. A screen not listed here shows no button.
 */
export const primaryActionFor = (pathname: string): PrimaryAction | null => {
  const path = pathname.replace(/\/+$/, "") || "/";
  switch (path) {
    case MAIL_MODULE_PATH:
      return {
        kind: "link",
        icon: "compose",
        labelKey: "crm.shell.new_message",
        // The mail module opens its composer from this address parameter.
        to: `${MAIL_MODULE_PATH}?compose=new`,
      };
    case "/contacts":
      return {
        kind: "link",
        icon: "newContact",
        labelKey: "crm.shell.new_contact",
        to: "/contacts/create",
      };
    case "/companies":
      return {
        kind: "link",
        icon: "newCompany",
        labelKey: "crm.shell.new_company",
        to: "/companies/create",
      };
    case "/deals":
      return {
        kind: "link",
        icon: "newDeal",
        labelKey: "crm.shell.new_deal",
        to: "/deals/create",
      };
    case "/tasks":
      return {
        kind: "new-task",
        icon: "newTask",
        labelKey: "crm.shell.new_task",
      };
    case "/tags":
      return {
        kind: "new-tag",
        icon: "newTag",
        labelKey: "crm.shell.new_tag",
      };
    default:
      return null;
  }
};
