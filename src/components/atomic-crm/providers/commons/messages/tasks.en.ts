// English texts of the Tasks screen (see tasks.fr.ts).
export default {
  resources: {
    tasks: {
      types: {
        none: "None",
        email: "Email",
        demo: "Demo",
        lunch: "Lunch",
        meeting: "Meeting",
        "follow-up": "Follow-up",
        "thank-you": "Thank you",
        ship: "Ship",
        call: "Call",
      },
      actions: {
        mark_done: 'Mark "%{text}" as done',
        mark_undone: 'Mark "%{text}" as to do',
      },
      scope: {
        label: "Tasks to show",
        mine: "My tasks",
        all: "All tasks",
      },
      due: {
        today: "Today",
        tomorrow: "Tomorrow",
        in_days: "In %{days} d",
        overdue: "Overdue by %{days} d",
      },
      done_toast: "Task completed",
      update_failed: "The task could not be updated. Change reverted.",
      undo_failed: "Could not undo: the task could not be reopened",
    },
  },
};
