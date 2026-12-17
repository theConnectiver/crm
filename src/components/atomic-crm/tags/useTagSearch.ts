import { useState } from "react";

import type { Tag } from "../types";

// Below this many tags the picker stays a plain list.
export const TAG_SEARCH_THRESHOLD = 10;

/** Client-side type-to-filter over an already loaded tag list. */
export const useTagSearch = (tags: Tag[] | undefined) => {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visibleTags = needle
    ? tags?.filter((tag) => tag.name.toLowerCase().includes(needle))
    : tags;
  const hasSearch = (tags?.length ?? 0) > TAG_SEARCH_THRESHOLD;
  return { query, setQuery, visibleTags, hasSearch };
};
