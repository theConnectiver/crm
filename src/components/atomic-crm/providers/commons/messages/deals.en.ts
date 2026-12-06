// Texts of the Deals screens (board, record, edit, create).
export default {
  crm: {
    deals: {
      title: "Deals",
      search: "Search a deal",
      filters: "Filters",
      stages: {
        opportunity: "Opportunity",
        "proposal-sent": "Proposal sent",
        "in-negociation": "In negotiation",
        won: "Won",
        lost: "Lost",
        delayed: "Delayed",
      },
      categories: {
        other: "Other",
        copywriting: "Copywriting",
        "print-project": "Print project",
        "ui-design": "UI design",
        "website-design": "Website design",
      },
      column_empty: "No deals",
      drag_instructions:
        "To move this deal, press the space bar, then the arrow keys, then the space bar again to drop it.",
      results: "%{smart_count} deal |||| %{smart_count} deals",
      announce: {
        start:
          "Deal %{name} picked up in stage %{stage}, position %{position}. Use the arrow keys to move it.",
        update: "Deal %{name}: stage %{stage}, position %{position}.",
        update_none: "Deal %{name}: no destination.",
        drop: "Deal %{name} moved to stage %{stage}, position %{position}.",
        cancel:
          "Move cancelled. Deal %{name} stays in stage %{stage}, position %{position}.",
      },
      move_to: "Move %{name} to stage",
      moved_toast: "Deal %{name} moved to stage %{stage}",
      stage_tabs: "Deal stages",
      date_placeholder: "dd/mm/yyyy",
      reindex_error:
        "The deal is created, but the order of the deals in its stage could not be updated.",
      move_error: "The deal could not be moved.",
      add_to_stage: "Add a deal to stage %{stage}",
      empty_filtered: "No deal matches these filters.",
      none_selected: "Nothing selected",
      selected_summary:
        "%{smart_count} selected: %{names} |||| %{smart_count} selected: %{names}",
      remove_choice: "Remove %{name}",
      organization: "Organization",
    },
  },
};
