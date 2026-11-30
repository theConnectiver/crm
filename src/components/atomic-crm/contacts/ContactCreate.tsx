import { CreateBase, Form, type MutationMode } from "ra-core";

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
  return (
    <CreateBase
      redirect="show"
      transform={cleanupContactForCreate}
      mutationMode={mutationMode}
    >
      <div className="mt-2 flex border-t pt-5 lg:mr-72">
        <div className="flex-1">
          <Form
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
