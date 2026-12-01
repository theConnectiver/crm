import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider } from "ra-core";

import type { Tag } from "../types";

export function useCreateTag() {
  const dataProvider = useDataProvider();
  const queryClient = useQueryClient();

  return useCallback(
    async (data: Pick<Tag, "name" | "color">) => {
      const response = await dataProvider.create<Tag>("tags", { data });
      // The tag lists (this screen, the pickers) show the new tag at once.
      await queryClient.invalidateQueries({ queryKey: ["tags"] });
      return response.data;
    },
    [dataProvider, queryClient],
  );
}
