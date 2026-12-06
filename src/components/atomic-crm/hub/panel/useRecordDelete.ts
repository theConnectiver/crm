import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider, useTranslate } from "ra-core";
import type { RaRecord } from "ra-core";

import { useUndoableDelete } from "../../misc/undoableDelete";

/**
 * Deletes a record of the panel with no dialog: the row disappears at once, a
 * toast carries the message and "Annuler", and the DELETE is sent when the
 * toast expires (see `useUndoableDelete`). `messageKey` is the catalogue key of
 * the toast text.
 */
export const useRecordDelete = (
  resource: "tasks" | "contact_notes",
  messageKey: string,
) => {
  const dataProvider = useDataProvider();
  const queryClient = useQueryClient();
  const translate = useTranslate();
  const { undoableDelete, isHidden } = useUndoableDelete();

  const remove = (record: RaRecord) =>
    undoableDelete({
      id: record.id,
      message: translate(messageKey),
      run: async () => {
        await dataProvider.delete(resource, {
          id: record.id,
          previousData: record,
        });
        await queryClient.invalidateQueries({ queryKey: [resource] });
      },
    });

  return { remove, isHidden };
};
