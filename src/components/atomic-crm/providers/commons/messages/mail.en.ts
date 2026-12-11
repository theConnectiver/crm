// English texts of the Messagerie screen (the French file is the source of truth).
export default {
  crm: {
    mail: {
      page_title: "Mail",
      panes: {
        unavailable: "Mailbox unavailable",
        retry: "Retry",
        no_folders: "No folders",
        refresh: "Refresh the mailbox",
        unified: "All inboxes",
        collapse: "Collapse mailbox %{email}",
        expand: "Expand mailbox %{email}",
        account_tag: "Mailbox: %{email}",
        row_archive: "Archive message",
        row_trash: "Move message to trash",
        row_read: "Mark message as read",
        row_unread: "Mark message as unread",
        navigation: "Mailboxes and folders",
        boxes: "Mailboxes",
        folders: "Folders",
        reading: "Reading",
        reading_empty: "Pick a conversation to read it.",
        reading_empty_hint: "It opens here, with its replies.",
        rail: "Folder shortcuts",
        resize_folders: "Resize the folders pane",
        resize_list: "Resize the message list",
        resize_hint: "Drag to resize, double-click to reset",
        toggle: "Mailboxes and folders: %{name}",
      },
      roles: {
        inbox: "Inbox",
        drafts: "Drafts",
        sent: "Sent",
        archive: "Archive",
        junk: "Junk",
        trash: "Trash",
      },
      folder_menu: {
        actions: 'Folder actions "%{name}"',
        name_label: "Folder name",
        cancel: "Cancel",
        new_title: "New folder",
      },
      list: {
        summary: "%{messages}, %{unread}",
        messages_count: "%{smart_count} message |||| %{smart_count} messages",
        unread_count: "%{smart_count} unread |||| %{smart_count} unread",
        error: "Mail is unavailable right now. Try again in a moment.",
        unread_only: "Unread only",
        follow: "Add a star to this message",
        search_scope: "Search the mail",
        attachment: "Attachment",
        filtered_empty: "No message matches the filters.",
      },
      filters: {
        advanced: "Advanced search",
        from: "From",
        from_hint: "Name or address",
        subject: "Subject",
        subject_hint: "Words of the subject",
        attachment: "With an attachment",
        starred: "Starred",
        after: "Received from",
        before: "Received until",
        after_hint: "First day included",
        before_hint: "Last day included",
        reset: "Reset",
        scope: "These filters apply to every message of the folder.",
      },
      folders: {
        counters:
          "%{smart_count} unread of %{total} |||| %{smart_count} unread of %{total}",
      },
      actions: {
        flag: "Add a star",
        unflag: "Remove the star",
        junk: "Junk",
        clear_selection: "Clear the selection",
      },
      undo: {
        failed: "Cannot undo: the message could not be put back in its folder",
        archived:
          "%{smart_count} message archived |||| %{smart_count} messages archived",
        trashed:
          "%{smart_count} message deleted |||| %{smart_count} messages deleted",
        moved:
          "%{smart_count} message moved |||| %{smart_count} messages moved",
        destroyed:
          "%{smart_count} message deleted permanently |||| %{smart_count} messages deleted permanently",
      },
      reader: {
        compose_window: "Writing a message",
        toggle_full: "Full screen or panel",
      },
    },
  },
};
