import { CreateBase, Form, useTranslate } from "ra-core";

import { CompanyFormToolbar } from "./CompanyFormToolbar";
import { CompanyInputs } from "./CompanyInputs";
import { withHttps } from "./withHttps";

export const CompanyCreate = () => {
  const translate = useTranslate();
  return (
    <CreateBase redirect="show" transform={withHttps}>
      <section className="flex flex-col gap-5">
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight max-md:text-[22px]">
          {translate("crm.companies.new_title")}
        </h1>
        <Form warnWhenUnsavedChanges>
          <div className="flex flex-col gap-5">
            <CompanyInputs />
            <CompanyFormToolbar
              saveLabel={translate("resources.companies.action.create", {
                _: "Create Company",
              })}
            />
          </div>
        </Form>
      </section>
    </CreateBase>
  );
};
