import { useEffect } from "react";
import { useFormContext } from "react-hook-form";

import { useCurrentUser } from "../ownership/useOwnership";

/**
 * Fills the account manager (the owner) of a new contact with the signed-in
 * user once the users are known, unless a value is already there. The session
 * identity is only the e-mail, so the user id has to be looked up; the form
 * does not wait for it.
 */
export const DefaultOwner = () => {
  const me = useCurrentUser();
  const { getValues, setValue } = useFormContext();
  useEffect(() => {
    if (me && getValues("owner_id") === undefined) {
      setValue("owner_id", me.id);
    }
  }, [me, getValues, setValue]);
  return null;
};
