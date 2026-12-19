import { MailModule } from "./MailModule";
import { MAIL_MODULE_PATH } from "./route";

// The panes run edge to edge under the top bar: the page padding is cancelled
// at the sides and bottom (24 px / 40 px on desktop, 16 px on a phone); the top keeps the shell spacing.
// The phone top bar carries its own bottom rule, so no second line is drawn.
export const MailModulePage = () => (
  <div className="-mx-6 -mb-10 border-t max-md:-mx-4 max-md:-mt-2 max-md:-mb-4 max-md:border-t-0">
    <MailModule />
  </div>
);

MailModulePage.path = MAIL_MODULE_PATH;
