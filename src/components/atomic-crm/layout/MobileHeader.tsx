// Title row of the phone pages that carry their own header. It sits in the page
// flow under the shell's top bar, which owns the search field.
const MobileHeader = ({ children }: { children: React.ReactNode }) => {
  return (
    <header className="flex h-14 w-full items-center justify-between">
      {children}
    </header>
  );
};

export default MobileHeader;
