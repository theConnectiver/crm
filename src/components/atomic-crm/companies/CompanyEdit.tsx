import { EditBase, Form, useRecordContext, useTranslate } from "ra-core";

import type { Company } from "../types";
import { CompanyActions } from "./CompanyActions";
import { CompanyFormToolbar } from "./CompanyFormToolbar";
import { CompanyInputs } from "./CompanyInputs";
import { withHttps } from "./withHttps";

const EditTitle = () => {
  const translate = useTranslate();
  const record = useRecordContext<Company>();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="min-w-0 break-words text-[28px] font-semibold leading-tight tracking-tight max-md:text-[22px]">
        {record?.name ?? translate("resources.companies.action.edit")}
      </h1>
      <CompanyActions withEdit={false} />
    </div>
  );
};

export const CompanyEdit = () => (
  <EditBase actions={false} redirect="show" transform={withHttps}>
    <section className="flex flex-col gap-5">
      <EditTitle />
      <Form warnWhenUnsavedChanges>
        <div className="flex flex-col gap-5">
          <CompanyInputs />
          <CompanyFormToolbar />
        </div>
      </Form>
    </section>
  </EditBase>
);
