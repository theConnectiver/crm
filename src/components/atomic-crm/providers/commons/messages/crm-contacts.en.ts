// Texts of the CRM contact records (list, record, edit, create), English side.
export default {
  crm: {
    contact_grid: {
      fields_button: "Fields",
      fields_label: "Displayed fields",
      close: "Close",
      columns_button: "Columns",
      columns_label: "Table columns",
      move: "Move column %{column}",
      sort_by: "Sort by %{column}",
      resize: "Resize column %{column}",
      drag_instructions:
        "To move this column, press the space bar, then the arrow keys, then the space bar again to drop it.",
      announce: {
        start:
          "Column %{column} picked up, position %{position}. Use the arrow keys to move it.",
        update: "Column %{column}: position %{position}.",
        drop: "Column %{column} dropped at position %{position}.",
        cancel: "Move of column %{column} cancelled.",
      },
      views_button: "Views",
      views_label: "Saved views",
      views_empty: "No saved view.",
      view_name: "View name",
      view_save: "Save view",
      view_delete: "Delete view %{name}",
      views_error: "The view could not be saved.",
      save_error: "The change was not saved.",
      edit_cell: "Edit %{column}: %{value}",
      columns: {
        company: "Company",
        first_name: "First name",
        last_name: "Last name",
        title: "Job title",
      },
    },
    contact_records: {
      list_label: "Contact list",
      column_name: "Name",
      select_column: "Selection",
      select_mode: "Select",
      select_mode_done: "Done selecting",
      select_all: "Select all",
      bulk_merge: "Merge",
      select_row: "Select %{name}",
      search_label: "Search for a contact",
      search_hint: "Name, e-mail or phone",
      managed_by: "Account manager: %{owner}",
      statuses: {
        cold: "Cold",
        warm: "Warm",
        hot: "Hot",
        "in-contract": "In contract",
      },
      account_manager: "Account manager",
      email_label: "E-mail address",
      type_label: "Type",
      remove_email: "Remove e-mail address %{number}",
      remove_phone: "Remove phone number %{number}",
    },
  },
  resources: {
    contacts: {
      merge: {
        notes_moved:
          "%{smart_count} note joins the kept contact |||| %{smart_count} notes join the kept contact",
        tasks_moved:
          "%{smart_count} task joins the kept contact |||| %{smart_count} tasks join the kept contact",
        deals_moved:
          "%{smart_count} deal changes contact |||| %{smart_count} deals change contact",
        emails_moved:
          "%{smart_count} e-mail address is added to the kept contact |||| %{smart_count} e-mail addresses are added to the kept contact",
        phones_moved:
          "%{smart_count} phone number is added to the kept contact |||| %{smart_count} phone numbers are added to the kept contact",
      },
    },
  },
};
