// English texts of the assistant panel (see assistant.fr.ts).
export default {
  crm: {
    assistant: {
      title: "Assistant",
      subtitle:
        "Ask a question: the assistant acts with your rights, and any sensitive action waits for your approval.",
      question: "Your request",
      ask: "Send the request",
      empty: "No request yet.",
      steps: "Steps",
      status: {
        queued: "Waiting",
        running: "Running",
        done: "Done",
        failed: "Failed",
      },
      step_tool: "Tool used: %{name}",
      step_error: "Tool failed: %{name}",
      step_refused: "Tool refused: %{name}",
      tool: {
        search_everything: "CRM search",
        contact_overview: "contact overview",
        daily_brief: "daily brief",
        schedule_follow_up: "follow-up scheduling",
        list: "list lookup",
        get: "record lookup",
        create: "creation",
        update: "change",
        delete: "deletion",
        other: "CRM tool",
      },
      held: "Action %{id} is waiting for your approval",
      open_approval: "Open action %{id} in To approve",
      disabled_title: "The assistant is disabled",
      disabled_hint: "An administrator must enable it in Settings first.",
      error: {
        disabled: "The assistant is disabled.",
        too_many: "Too many requests are waiting. Try again shortly.",
        restart: "The request was interrupted by a server restart. Ask again.",
        unreachable: "The model cannot be reached.",
        timeout: "The model did not answer in time.",
        no_endpoint: "No model address is set.",
        http: "The model refused the request.",
        generic: "The request failed. Try again shortly.",
      },
    },
  },
};
