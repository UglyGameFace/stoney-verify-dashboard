// Both the form and the create handler need the same defaults when a
// server has no configured categories.
export const FALLBACK_CATEGORIES = [
  {
    id: null,
    name: "General Support",
    slug: "general-support",
    description: "General help, questions, and server support.",
    intake_type: "general",
    button_label: "Open Support Ticket",
    is_default: true,
  },
  {
    id: null,
    name: "Verification Issue",
    slug: "verification-issue",
    description: "Help with pending verification, missing verified role, or verification review.",
    intake_type: "verification",
    button_label: "Open Verification Ticket",
    is_default: false,
  },
  {
    id: null,
    name: "Appeals / Reports",
    slug: "appeals-reports",
    description: "Ban appeals, reports, and staff review requests.",
    intake_type: "appeal",
    button_label: "Open Appeal Ticket",
    is_default: false,
  },
  {
    id: null,
    name: "Report an incident",
    slug: "report",
    description: "Report a member or suspicious activity.",
    intake_type: "report",
    button_label: "Open Report Ticket",
    is_default: false,
  },
  {
    id: null,
    name: "Question",
    slug: "question",
    description: "Ask staff a question.",
    intake_type: "question",
    button_label: "Open Question Ticket",
    is_default: false,
  },
  {
    id: null,
    name: "COD / Service Support",
    slug: "cod-service-support",
    description: "Support for COD services, modded lobbies, older Call of Duty titles, and hosted service questions.",
    intake_type: "custom",
    button_label: "Open COD Support Ticket",
    is_default: false,
  },
];

export const ACTIVE_TICKET_STATUSES = ["open", "claimed", "active", "reopened"];
