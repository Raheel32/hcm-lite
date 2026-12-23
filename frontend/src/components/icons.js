// Every icon the app uses, in one list. vite.config.js asks Google Fonts for only these,
// which keeps the icon font to a few KB. Using an icon that is not listed logs an error in development.
export const ICONS = [
  "add", "admin_panel_settings", "arrow_back", "arrow_forward", "auto_awesome", "badge", "beach_access",
  "calendar_month", "campaign", "check_circle", "chevron_left", "chevron_right", "close", "co_present",
  "content_copy", "corporate_fare", "delete", "description",
  "domain", "download", "edit", "error", "event_available", "event_busy", "expand_more", "grid_view", "group", "groups",
  "history", "hub", "info", "key", "lock", "lock_clock", "login", "logout", "mail", "menu", "my_location", "notifications",
  "new_releases", "payments", "pending_actions", "photo_camera", "person_add", "person_off", "radio_button_unchecked", "receipt_long", "refresh",
  "rocket_launch", "schedule", "schema", "search", "settings", "shield", "support_agent", "table_rows",
  "trending_down", "verified_user", "visibility", "visibility_off", "wallet",
].sort();
