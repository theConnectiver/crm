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
      subtitle_csv: "Drop a CSV file: a preview shows before the import.",
      idle: {
        description_csv: "A CSV file imports contacts, companies or deals.",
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
      mapping: {
        title: "Column mapping",
        help: "Choose which column of your file feeds each contact field.",
        none: "Do not import",
        fields: {
          first_name: "First name",
          last_name: "Last name",
          company: "Company",
          title: "Job title",
          email_work: "Work email",
          email_home: "Home email",
          email_other: "Other email",
          phone_work: "Work phone",
          phone_home: "Home phone",
          phone_other: "Other phone",
          gender: "Gender",
          background: "Notes",
          first_seen: "Created on",
          last_seen: "Last seen",
          has_newsletter: "Newsletter",
          status: "Status",
          tags: "Tags",
          linkedin_url: "LinkedIn profile",
        },
      },
      duplicates: {
        title: "Possible duplicates",
        help: "%{count} row(s) look like an existing contact. Nothing is merged: choose for each one.",
        reason_email: "Same email address as %{where}.",
        reason_name_company: "Same name and company as %{where}.",
        against_existing: "an existing contact",
        against_file: "an earlier row of the file",
        skip: "Skip this row",
        create: "Create anyway",
        choice: "Choice for %{name}",
        truncated:
          "Only %{loaded} of your %{total} existing contacts were checked: duplicates among the others cannot be detected.",
      },
      sample_csv_link: "Download a CSV template",
    },
  },
};
