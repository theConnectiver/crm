// Sentences for failed calls: one per cause, always with the gesture to make.
export default {
  crm: {
    errors: {
      generic: "The request failed. Check the values you entered.",
      invalid_request: "The request failed. Check the values you entered.",
      offline: "Cannot connect. Check your network, then try again.",
      session_expired: "Your session has expired. Sign in again.",
      forbidden: "You do not have access to this action.",
      not_found: "Not found. Someone may have deleted it.",
      conflict: "Another change happened meanwhile. Refresh, then try again.",
      delete_blocked_foreign_children:
        "Cannot delete: linked records belong to other users.",
      too_large: "The file is too large.",
      too_many_requests: "Too many requests. Wait a moment, then try again.",
      unavailable: "The server does not answer. Try again in a moment.",
      server: "The server ran into a problem. Try again in a moment.",
      upstream:
        "The mail server does not respond properly. Try again in a moment.",
      not_implemented: "This feature is not available on this server yet.",
      timeout: "The server is taking too long. Try again.",
      load_title: "Cannot load the data",
      retry: "Try again",
      render_title: "This screen ran into a problem",
      render_message:
        "Something went wrong while showing this screen. The rest of the app still works: try again, or open another screen.",
      chunk_title: "This screen could not load",
      chunk_message:
        "A part of the app could not be downloaded, probably after an update or a network cut. Reload the page to try again.",
      details: "Technical details",
      loading: "Loading",
      validation: {
        domain: "Enter a valid domain name, for example example.com.",
        email: "Enter a valid e-mail address.",
        local_part: "Enter the part of the address before the @.",
        address_or_domain:
          "Enter an e-mail address, or a domain written @example.org.",
        ip_network: "Enter an IP address or a CIDR network.",
        dkim_selector:
          "The selector only accepts lowercase letters, digits and hyphens.",
        snake_case:
          "Use lowercase letters, digits and underscores, starting with a letter.",
        unique: "This value already exists.",
        end_after_start: "The end must come after the start.",
      },
    },
  },
};
