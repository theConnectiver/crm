import { createContext, useContext, type ReactNode } from "react";

import { usePreviewId } from "./usePreviewId";

type Preview = ReturnType<typeof usePreviewId>;

const PreviewContext = createContext<Preview | null>(null);

/** One selection for a whole list screen; rows read it with `usePreview`. */
export const PreviewProvider = ({
  children,
}: {
  children: (preview: Preview) => ReactNode;
}) => {
  const preview = usePreviewId();
  return (
    <PreviewContext.Provider value={preview}>
      {children(preview)}
    </PreviewContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const usePreview = (): Preview | null => useContext(PreviewContext);
