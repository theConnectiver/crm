import { Navigate, useLocation } from "react-router";

/** The former address book lived here; it is now the contact list. */
export const LEGACY_ADDRESS_BOOK_PATH = "/address-book";

export const AddressBookRedirect = () => {
  const { search } = useLocation();
  return <Navigate to={{ pathname: "/contacts", search }} replace />;
};
