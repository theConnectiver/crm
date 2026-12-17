import { useGetList, useTranslate } from "ra-core";
import { useRef } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import type { Contact, Tag } from "../types";

/**
 * Asks before a tag is deleted: names the tag and how many contacts lose it.
 * Cancel takes the focus, so a stray Enter never deletes.
 */
export const DeleteTagDialog = ({
  tag,
  onCancel,
  onConfirm,
}: {
  tag: Tag;
  onCancel: () => void;
  onConfirm: () => void;
}) => {
  const translate = useTranslate();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const { total } = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 1 },
    sort: { field: "id", order: "ASC" },
    filter: { "tags@cs": `{${tag.id}}` },
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        role="alertdialog"
        showCloseButton={false}
        initialFocus={cancelRef}
      >
        <DialogHeader>
          <DialogTitle>
            {translate("resources.tags.confirm_delete_title", {
              name: tag.name,
            })}
          </DialogTitle>
          <DialogDescription>
            {translate("resources.tags.confirm_delete_body", {
              smart_count: total ?? 0,
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={cancelRef} variant="outline" onClick={onCancel}>
            {translate("ra.action.cancel")}
          </Button>
          <Button variant="destructive" onClick={onConfirm}>
            {translate("resources.tags.confirm_delete_action")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
