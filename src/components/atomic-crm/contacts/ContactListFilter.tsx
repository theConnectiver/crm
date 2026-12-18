import { Clock, Tag, TrendingUp } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { useGetList, useListContext, useTranslate } from "ra-core";
import { ToggleFilterButton } from "@/components/admin/toggle-filter-button";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

import { FilterCategory } from "../filters/FilterCategory";
import { Status } from "../misc/Status";
import { getTagBackgroundColor, getTagTextColor } from "../tags/colors";
import { TagLimitHint, TagSearchInput } from "../tags/TagSearch";
import { useTagSearch } from "../tags/useTagSearch";
import { useTags } from "../tags/useTags";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { ResponsiveFilters } from "../misc/ResponsiveFilters";
import { useCurrentUser } from "../ownership/useOwnership";
import { useIsMobile } from "@/hooks/use-mobile";
import { ActiveFilterButton, getIsSelected } from "../misc/ActiveFilterButton";
import { OrganizationFilter, OwnerFilter } from "../ownership/OwnershipFilters";
import { ActionGlyph } from "../misc/IconAction";
import { getLastSeenPresets } from "./lastSeenPresets";

const TagFilterBadge = ({ name, color }: { name: string; color?: string }) => (
  <Badge
    variant="secondary"
    title={name}
    className="max-w-full min-w-0 shrink truncate text-sm md:text-xs font-normal cursor-pointer"
    style={{
      backgroundColor: getTagBackgroundColor(color),
      color: getTagTextColor(color),
    }}
  >
    <span className="truncate">{name}</span>
  </Badge>
);

export const ContactListFilter = ({ sheet = false }: { sheet?: boolean }) => {
  const { noteStatuses } = useConfigurationContext();
  const isMobile = useIsMobile();
  const { data, total } = useTags();
  const { query, setQuery, visibleTags, hasSearch } = useTagSearch(data);

  const categories = (
    <>
      <FilterCategory
        label="resources.contacts.fields.last_seen"
        icon={<Clock />}
      >
        {getLastSeenPresets().map((preset) => (
          <ToggleFilterButton
            key={preset.label}
            className="w-auto md:w-full justify-between h-10 md:h-8"
            label={preset.label}
            value={preset.value}
            size={isMobile ? "lg" : undefined}
          />
        ))}
      </FilterCategory>

      <FilterCategory
        label="resources.notes.fields.status"
        icon={<TrendingUp />}
      >
        {noteStatuses.map((status) => (
          <ToggleFilterButton
            key={status.value}
            className="w-auto md:w-full justify-between h-10 md:h-8"
            label={<Status status={status.value} />}
            value={{ status: status.value }}
            size={isMobile ? "lg" : undefined}
          />
        ))}
      </FilterCategory>

      <FilterCategory label="resources.contacts.filters.tags" icon={<Tag />}>
        {hasSearch && <TagSearchInput value={query} onChange={setQuery} />}
        {visibleTags &&
          visibleTags.map((record) => (
            <ToggleFilterButton
              className="w-auto md:w-full min-w-0 justify-between h-10 md:h-8"
              key={record.id}
              label={<TagFilterBadge name={record.name} color={record.color} />}
              value={{ "tags@cs": `{${record.id}}` }}
              size={isMobile ? "lg" : undefined}
            />
          ))}
        <TagLimitHint total={total} returned={data?.length} />
      </FilterCategory>

      <FilterCategory
        icon={<ActionGlyph action="select" />}
        label="resources.contacts.filters.tasks"
      >
        <ToggleFilterButton
          className="w-full justify-between h-10 md:h-8"
          label="resources.tasks.filters.with_pending"
          value={{ "nb_tasks@gt": 0 }}
          size={isMobile ? "lg" : undefined}
        />
      </FilterCategory>

      <OwnerFilter label="crm.contact_records.account_manager" />
      <OrganizationFilter drafts />
    </>
  );

  // On a phone the filters open in a sheet; the header's global search finds names.
  if (isMobile || sheet) {
    return <ResponsiveFilters sheet>{categories}</ResponsiveFilters>;
  }
  // On a desktop they are a plain column: no frame, the name search sits above the table.
  return (
    <aside className="flex w-52 min-w-52 flex-col gap-2 pt-1 [&_button]:rounded-lg [&_button]:transition-colors [&_button:hover]:bg-brand-soft">
      {categories}
    </aside>
  );
};

// Past this many active chips the rest collapse into a single "+N" chip.
const MAX_VISIBLE_FILTER_CHIPS = 3;
const CHIP_CLASS = "w-auto justify-between h-8 min-w-0 max-w-full";

export const ContactListFilterSummary = () => {
  const { noteStatuses } = useConfigurationContext();
  // The identity id is the session e-mail; the account manager is a user id.
  const me = useCurrentUser();
  const translate = useTranslate();
  const [expanded, setExpanded] = useState(false);
  const { data } = useGetList("tags", {
    pagination: { page: 1, perPage: 10 },
    sort: { field: "name", order: "ASC" },
  });
  const { filterValues } = useListContext();
  const hasFilters = !!Object.entries(filterValues || {}).filter(
    ([key]) => key !== "q",
  ).length;

  if (!hasFilters) {
    return null;
  }

  const chips = [
    ...getLastSeenPresets().map((preset) => ({
      key: preset.label,
      label: preset.label as React.ReactElement | string,
      value: preset.value,
    })),
    ...noteStatuses.map((status) => ({
      key: `status-${status.value}`,
      label: (
        <span>
          <Status status={status.value} />
        </span>
      ),
      value: { status: status.value },
    })),
    ...(data ?? []).map((record) => ({
      key: `tag-${record.id}`,
      label: <TagFilterBadge name={record.name} color={record.color} />,
      value: { "tags@cs": `{${record.id}}` },
    })),
    {
      key: "pending",
      label: "resources.tasks.filters.with_pending",
      value: { "nb_tasks@gt": 0 },
    },
    // Without an id the value is empty and would match every filter set.
    ...(me?.id
      ? [
          {
            key: "mine",
            label: "resources.contacts.filters.managed_by_me",
            value: { owner_id: me.id },
          },
        ]
      : []),
  ];
  const active = chips.filter((chip) =>
    getIsSelected(chip.value, filterValues),
  );
  const hiddenCount = expanded
    ? 0
    : Math.max(0, active.length - MAX_VISIBLE_FILTER_CHIPS);
  const visibleKeys = new Set(
    (hiddenCount ? active.slice(0, MAX_VISIBLE_FILTER_CHIPS) : active).map(
      (chip) => chip.key,
    ),
  );

  // Backspace/Delete removes the focused chip; focus moves to the next one.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Backspace" && event.key !== "Delete") return;
    const target = event.target as HTMLElement;
    if (!target.matches("[data-filter-chip]")) return;
    event.preventDefault();
    const container = event.currentTarget;
    const all = Array.from(
      container.querySelectorAll<HTMLElement>("[data-filter-chip]"),
    );
    const next = all[all.indexOf(target) + 1];
    (next ?? container).focus();
    target.click();
  };

  return (
    <div
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      className="flex min-w-0 max-w-full flex-wrap items-start mb-4 gap-1 outline-none"
    >
      {chips
        .filter((chip) => visibleKeys.has(chip.key))
        .map((chip) => (
          <ActiveFilterButton
            key={chip.key}
            className={CHIP_CLASS}
            label={chip.label}
            value={chip.value}
          />
        ))}
      {hiddenCount > 0 && (
        <Button
          variant="secondary"
          size="sm"
          className="h-8 px-2 cursor-pointer"
          aria-label={translate("resources.contacts.filters.more_active", {
            count: hiddenCount,
            _: "%{count} more filters",
          })}
          onClick={() => setExpanded(true)}
        >
          {`+${hiddenCount}`}
        </Button>
      )}
    </div>
  );
};
