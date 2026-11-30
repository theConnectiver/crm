import { CreateBase, Form, useGetIdentity, useTranslate } from "ra-core";

import { CompanyFormToolbar } from "./CompanyFormToolbar";
import { CompanyInputs } from "./CompanyInputs";
import { withHttps } from "./withHttps";

export const CompanyCreate = () => {
  const { identity } = useGetIdentity();
  const translate = useTranslate();
  return (
    <CreateBase redirect="show" transform={withHttps}>
      <section className="flex flex-col gap-5">
        <h1 className="text-[22px] font-semibold">
          {translate("crm.companies.new_title")}
        </h1>
        <Form defaultValues={{ sales_id: identity?.id }}>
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
