// English texts of the "À valider" screen (see approvals.fr.ts).
export default {
  crm: {
    approvals: {
      subtitle:
        "Sensitive actions an AI asked for wait here for your approval before they run. You only see your own requests; secret fields are masked.",
      filter: "Filter by state",
      filters: {
        pending: "Pending",
        approved: "Approved",
        rejected: "Rejected",
        expired: "Expired",
      },
      empty: {
        pending: "Nothing to approve.",
        approved: "No approved action.",
        rejected: "No rejected action.",
        expired: "No expired action.",
      },
      empty_hint: "Requests from AIs appear here.",
      status: {
        pending: "Pending",
        approved: "Approved",
        executed: "Executed",
        failed: "Failed",
        rejected: "Rejected",
        expired: "Expired",
      },
      requested_by: "Requested by %{requester}",
      requester_oauth: "an AI application (#%{id})",
      requester_key: "an API key (#%{id})",
      result_code: "Response code: %{code}",
      show_preview: "Show details",
      hide_preview: "Hide details",
      approve: "Approve",
      reject: "Reject",
      executed_toast: "Action executed.",
      rejected_toast: "Action rejected.",
      failed_toast: "The action failed (code %{code}).",
      error: "The request failed. Try again.",
      risk: {
        high: "High risk (%{smart_count}): send, delete, merge, invite, admin",
        medium: "Moderate risk (%{smart_count})",
      },
      pending_count:
        "%{smart_count} pending action |||| %{smart_count} pending actions",
    },
  },
};
