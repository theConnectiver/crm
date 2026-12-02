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
      move_to: "Move %{name} to stage",
      date_placeholder: "dd/mm/yyyy",
      reindex_error:
        "The deal is created, but the order of the deals in its stage could not be updated.",
      move_error: "The deal could not be moved.",
      empty_filtered: "No deal matches these filters.",
      none_selected: "Nothing selected",
      selected_summary:
        "%{smart_count} selected: %{names} |||| %{smart_count} selected: %{names}",
      remove_choice: "Remove %{name}",
      organization: "Organization",
    },
  },
};
