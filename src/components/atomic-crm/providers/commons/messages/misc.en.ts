// Texts of the miscellaneous screens (not-found page, import page).
export default {
  crm: {
    undo: {
      action: "Undo",
      failed: "Deletion failed",
    },
    not_found: {
      title: "Page not found",
      message: "The address is incorrect, or the link is out of date.",
      links: {
        contacts: "Contacts",
        deals: "Deals",
        home: "Home",
      },
    },
    access_denied: {
      title: "Access reserved for the administrator",
      back: "Back to home",
    },
    import: {
      title: "Import data",
      subtitle: "Drop a CSV or JSON file: a preview shows before the import.",
      idle: {
        description_1:
          "A CSV file imports contacts, companies or deals; a JSON file imports the team, companies, contacts, notes and tasks.",
        description_2: "JSON file template:",
      },
      file_label: "File to import",
      drop: "Drop your file here, or tap to choose it",
      resource: "CSV file data",
      preview: {
        title: "Preview",
        summary_csv: "%{total} rows found (%{entity}).",
        summary_json: "JSON file: %{details}.",
        shown: "Preview of the first %{shown} rows.",
      },
      toast: {
        complete:
          "Import complete: %{imported} records imported, %{failed} failed.",
      },
      error: {
        invalid_file:
          "This file is empty or unreadable. Check that it is a valid CSV or JSON file.",
        too_large: "This file is over 10 MB. Split it into smaller files.",
      },
      entities: {
        sales: "Team",
        companies: "Companies",
        contacts: "Contacts",
        deals: "Deals",
        notes: "Notes",
        tasks: "Tasks",
      },
      sample_link: "sample file",
      sample_csv_link: "Download a CSV template",
    },
  },
};
