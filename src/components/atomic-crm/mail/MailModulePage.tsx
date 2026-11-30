import { MailModule } from "./MailModule";
import { MAIL_MODULE_PATH } from "./route";

export const MailModulePage = () => (
  <div className="max-w-screen-xl mx-auto mt-4">
    <MailModule />
  </div>
);

MailModulePage.path = MAIL_MODULE_PATH;
