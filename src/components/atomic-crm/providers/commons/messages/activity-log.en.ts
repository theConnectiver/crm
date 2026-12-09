// English texts of the "Activité" screen (see activity-log.fr.ts).
export default {
  crm: {
    activity: {
      subtitle:
        "Every change to your data, with its author. A change can be undone as long as the record has not changed since.",
      filter: "Filter by author",
      filters: {
        all: "All",
        user: "Users",
        client: "Applications",
        assistant: "Assistant",
      },
      actor: {
        user: "User",
        client: "Application",
        assistant: "Assistant",
        system: "System",
      },
      actor_named: {
        user: "By %{name}",
        client: "By the application %{name}",
        assistant: "By the assistant %{name}",
        system: "System",
      },
      action: {
        create: "%{entity} no. %{id} created",
        update: "%{entity} no. %{id} updated",
        delete: "%{entity} no. %{id} deleted",
      },
      entities: {
        companies: "Company",
        contacts: "Contact",
        contact_notes: "Contact note",
        deals: "Deal",
        deal_notes: "Deal note",
        tags: "Tag",
        tasks: "Task",
      },
      is_undo: "Undo",
      undo: "Undo this change",
      undone: "Change undone.",
      undo_failed: "Cannot undo: the record changed since this change.",
      empty: "No change for this filter.",
      more: "Show more",
      error: "The request failed. Try again.",
    },
  },
};
