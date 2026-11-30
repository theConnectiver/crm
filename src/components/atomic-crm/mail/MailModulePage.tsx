import { MailModule } from "./MailModule";
import { MAIL_MODULE_PATH } from "./route";

// The panes run edge to edge under the top bar: the page padding is cancelled.
export const MailModulePage = () => (
  <div className="-m-6 border-t max-[759px]:-m-4 max-[759px]:border-t">
    <MailModule />
  </div>
);

MailModulePage.path = MAIL_MODULE_PATH;
