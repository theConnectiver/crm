import { MailModule } from "./MailModule";
import { MAIL_MODULE_PATH } from "./route";

// The panes run edge to edge under the top bar: the page padding is cancelled.
export const MailModulePage = () => (
  <div className="-m-6 border-t max-md:-m-4 max-md:border-t">
    <MailModule />
  </div>
);

MailModulePage.path = MAIL_MODULE_PATH;
