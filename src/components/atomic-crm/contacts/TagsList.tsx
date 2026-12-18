import { createContext, useContext, type ReactNode } from "react";
import { RecordContextProvider, useGetMany, useRecordContext } from "ra-core";
import { ReferenceArrayField } from "@/components/admin/reference-array-field";
import { SingleFieldList } from "@/components/admin/single-field-list";
import { Badge } from "@/components/ui/badge";
import { getTagBackgroundColor, getTagTextColor } from "../tags/colors";
import { cn } from "@/lib/utils";

const ColoredBadge = (props: any) => {
  const record = useRecordContext();
  if (!record) return null;
  return (
    <Badge
      {...props}
      style={{
        backgroundColor: getTagBackgroundColor(record.color),
        color: getTagTextColor(record.color),
        border: 0,
      }}
      variant="outline"
      className={cn("font-normal", props.className)}
    >
      {record.name}
    </Badge>
  );
};

type PageTags = Map<number, { id: number; name: string; color: string }>;
const PageTagsContext = createContext<PageTags | null>(null);

/** Fetches the tags of a whole page of contacts with a single request. */
export const PageTagsProvider = ({
  contacts,
  children,
}: {
  contacts: { tags?: number[] }[] | undefined;
  children: ReactNode;
}) => {
  const ids = [...new Set((contacts ?? []).flatMap((c) => c.tags ?? []))].sort(
    (a, b) => a - b,
  );
  const { data } = useGetMany("tags", { ids }, { enabled: ids.length > 0 });
  const tags: PageTags = new Map((data ?? []).map((tag) => [tag.id, tag]));
  return (
    <PageTagsContext.Provider value={tags}>{children}</PageTagsContext.Provider>
  );
};

export const TagsList = () => {
  const pageTags = useContext(PageTagsContext);
  const contact = useRecordContext<{ tags?: number[] }>();
  if (!pageTags) return <ReferenceTagsList />;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {(contact?.tags ?? []).map((id) => {
        const tag = pageTags.get(id);
        return tag ? (
          <RecordContextProvider key={id} value={tag}>
            <ColoredBadge />
          </RecordContextProvider>
        ) : null;
      })}
    </span>
  );
};

const ReferenceTagsList = () => (
  <ReferenceArrayField
    className="inline-block"
    resource="contacts"
    source="tags"
    reference="tags"
  >
    <SingleFieldList>
      <ColoredBadge source="name" />
    </SingleFieldList>
  </ReferenceArrayField>
);
