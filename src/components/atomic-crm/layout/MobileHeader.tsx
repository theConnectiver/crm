import { GlobalSearchButton } from "../search/GlobalSearchButton";

// Title row of the phone pages that carry their own header. It sits in the page
// flow under the shell's top bar. The search icon stays until the screens that
// use it are rebuilt (UX-CRMContacts, UX-Companies), whose existing tests rely on it.
const MobileHeader = ({ children }: { children: React.ReactNode }) => {
  return (
    <header className="flex h-14 w-full items-center justify-between">
      {children}
      <GlobalSearchButton variant="icon" />
    </header>
  );
};

export default MobileHeader;
