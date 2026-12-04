import { useEffect, useRef, useState } from "react";
import {
  useDelete,
  useGetRecordRepresentation,
  useShowContext,
  useTranslate,
} from "ra-core";
import type { ShowBaseProps } from "ra-core";
import { useNavigate, useSearchParams } from "react-router";

import { useIsMobile } from "@/hooks/use-mobile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ContactEditSheet } from "../contacts/ContactEditSheet";
import { useTrackRecentContact } from "../contacts/useRecentContacts";
import { AsideSection } from "../misc/AsideSection";
import { useUndoableDelete } from "../misc/undoableDelete";
import { NoteCreateSheet } from "../notes/NoteCreateSheet";
import { TaskCreateSheet } from "../tasks/TaskCreateSheet";
import type { Contact } from "../types";
import { HubHeader } from "./HubHeader";
import { HubLoadError, HubProviders } from "./HubProviders";
import { HUB_TABS, hubBackTarget, parseHubTab } from "./hubKeys";
import { HUB_SLOTS, HUB_TAB_LABELS } from "./hubSlots";

/**
 * `/contacts/:id`: the contact hub. One surface under the header: on a
 * desktop the thread in the centre and a 320 px side zone behind a 1 px edge;
 * on a phone a strip of tabs. What each slot shows is picked in `hubSlots.ts`.
 */
export const HubPage = (props: ShowBaseProps = {}) => (
  <HubProviders {...props}>
    <HubContent />
  </HubProviders>
);

const HubContent = () => {
  const { record, isPending, error } = useShowContext<Contact>();
  useTrackRecentContact();
  if (isPending) return null;
  // A cached record stays on screen when a refresh fails (offline).
  if (!record) return error ? <HubLoadError /> : null;
  return <HubReady record={record} />;
};

const HubReady = ({ record }: { record: Contact }) => {
  const translate = useTranslate();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [noteOpen, setNoteOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const getName = useGetRecordRepresentation("contacts");
  const [deleteOne] = useDelete();
  const { undoableDelete, isHidden } = useUndoableDelete();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const back = hubBackTarget(params.get("from"));
  const onDelete = () => {
    const name = String(getName(record));
    undoableDelete({
      id: record.id,
      message: translate("crm.hub.deleted", { name }),
      // The DELETE may also fire when the page is left: only a page still on
      // screen sends the user back.
      run: async () => {
        await deleteOne(
          "contacts",
          { id: record.id, previousData: record },
          { returnPromise: true },
        );
        if (mounted.current) navigate(back);
      },
    });
  };

  // The contact is gone from the page while the "Annuler" toast is up.
  if (isHidden(record.id)) return null;

  const activeTab = parseHubTab(params.get("tab"));
  const Thread = HUB_SLOTS.thread;

  return (
    <div data-slot="hub" className="flex min-w-0 flex-col">
      <NoteCreateSheet
        open={noteOpen}
        onOpenChange={setNoteOpen}
        contact_id={record.id}
      />
      <TaskCreateSheet
        open={taskOpen}
        onOpenChange={setTaskOpen}
        contact_id={record.id}
      />
      <ContactEditSheet
        open={editOpen}
        onOpenChange={setEditOpen}
        contactId={record.id}
      />
      <HubHeader
        onNote={() => setNoteOpen(true)}
        onTask={() => setTaskOpen(true)}
        onEdit={() => setEditOpen(true)}
        onDelete={onDelete}
      />
      {isMobile ? (
        <Tabs
          value={activeTab}
          onValueChange={(tab) =>
            setParams(
              (previous) => {
                const next = new URLSearchParams(previous);
                next.set("tab", String(tab));
                return next;
              },
              { replace: true },
            )
          }
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-5">
            {HUB_TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab} className="px-1">
                {translate(HUB_TAB_LABELS[tab])}
              </TabsTrigger>
            ))}
          </TabsList>
          {HUB_TABS.map((tab) => {
            const Slot = HUB_SLOTS[tab];
            return (
              <TabsContent key={tab} value={tab} className="pt-2">
                {tab === activeTab ? <Slot /> : null}
              </TabsContent>
            );
          })}
        </Tabs>
      ) : (
        <div className="flex min-w-0">
          <section
            aria-label={translate(HUB_TAB_LABELS.thread)}
            className="min-w-0 flex-1 pt-4 pr-6"
          >
            <Thread />
          </section>
          <aside className="w-80 shrink-0 border-l pt-4 pl-6">
            {(["infos", "tasks", "deals", "files"] as const).map((tab) => {
              const Slot = HUB_SLOTS[tab];
              return tab === "infos" ? (
                <Slot key={tab} />
              ) : (
                <AsideSection key={tab} title={translate(HUB_TAB_LABELS[tab])}>
                  <Slot />
                </AsideSection>
              );
            })}
          </aside>
        </div>
      )}
    </div>
  );
};
