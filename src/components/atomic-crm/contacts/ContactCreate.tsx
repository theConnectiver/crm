import { CreateBase, Form, useTranslate, type MutationMode } from "ra-core";

import { ContactInputs } from "./ContactInputs";
import { DefaultOwner } from "./DefaultOwner";
import { FormToolbar } from "../layout/FormToolbar";
import {
  cleanupContactForCreate,
  defaultEmailJsonb,
  defaultPhoneJsonb,
} from "./contactModel";

/**
 * A contact is written to Stalwart first (C3): wait for the server's answer, so
 * a refusal shows an error and nothing looks saved.
 */
export const ContactCreate = ({
  mutationMode = "pessimistic",
}: {
  mutationMode?: MutationMode;
}) => {
  const translate = useTranslate();
  return (
    <CreateBase
      redirect="show"
      transform={cleanupContactForCreate}
      mutationMode={mutationMode}
    >
      <div className="mt-2 flex border-t pt-5 lg:mr-72">
        <div className="min-w-0 flex-1">
          <h1 className="mb-4 text-[22px] leading-tight font-semibold">
            {translate("resources.contacts.action.new")}
          </h1>
          <Form
            warnWhenUnsavedChanges
            defaultValues={{
              email_jsonb: defaultEmailJsonb,
              phone_jsonb: defaultPhoneJsonb,
            }}
          >
            <DefaultOwner />
            <ContactInputs />
            <FormToolbar />
          </Form>
        </div>
      </div>
    </CreateBase>
  );
};
