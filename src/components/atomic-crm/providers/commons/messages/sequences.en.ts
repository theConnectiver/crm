// English texts of the sequences screen (see sequences.fr.ts).
export default {
  crm: {
    sequences: {
      subtitle:
        "A sequence chains follow-ups: each step creates a task for you on the planned day. Nothing is ever sent automatically: a mail step only holds a draft to validate.",
      empty: "No sequence.",
      empty_hint: "Create a sequence to plan your follow-ups.",
      new: "New sequence",
      edit: "Edit the sequence",
      delete: "Delete the sequence",
      delete_confirm_title: "Delete the sequence",
      delete_confirm:
        'Delete the sequence "%{name}"? Enrolled contacts will no longer be followed up.',
      delete_confirm_action: "Confirm deletion",
      cancel: "Cancel",
      save: "Save the sequence",
      save_error:
        "The sequence could not be saved. Give it a name and at least one step with a text.",
      add_step: "Add a step",
      remove_step: "Remove the step",
      step_count: "%{smart_count} step |||| %{smart_count} steps",
      step_summary: "D+%{days} · %{kind}: %{text}",
      kinds: { task: "Task", mail_draft: "Mail draft" },
      fields: {
        name: "Sequence name",
        day_offset: "Day (D+)",
        kind: "Step type",
        text: "Task text",
        draft: "Mail draft",
      },
      enrollments_title: "Follow-up sequences",
      no_enrollment: "No sequence running.",
      next_step: "next step on %{date}",
      choose: "Sequence",
      enroll: "Enroll in the sequence",
      unenroll: "Stop the sequence",
      load_error: "The sequences could not be loaded.",
      enroll_error:
        "Enrollment failed: the contact may already be enrolled in this sequence.",
    },
  },
};
