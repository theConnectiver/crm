import { EditBase, Form, useRecordContext, useTranslate } from "ra-core";

import type { Company } from "../types";
import { CompanyFormToolbar } from "./CompanyFormToolbar";
import { CompanyInputs } from "./CompanyInputs";
import { withHttps } from "./withHttps";

const EditTitle = () => {
  const translate = useTranslate();
  const record = useRecordContext<Company>();
  return (
    <h1 className="text-[22px] font-semibold">
      {record?.name ?? translate("resources.companies.action.edit")}
    </h1>
  );
};

export const CompanyEdit = () => (
  <EditBase actions={false} redirect="show" transform={withHttps}>
    <section className="flex flex-col gap-5">
      <EditTitle />
      <Form>
        <div className="flex flex-col gap-5">
          <CompanyInputs />
          <CompanyFormToolbar />
        </div>
      </Form>
    </section>
  </EditBase>
);
