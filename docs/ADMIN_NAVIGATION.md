# Administrator navigation

The development prefix is `/dev/admin`. Real `/admin/*` paths remain unavailable pending Phase 3 authentication and authorization.

| Group          | Preview destinations                                                             |
| -------------- | -------------------------------------------------------------------------------- |
| Workspace      | `dashboard`, `patients`, `appointments`, `doctors`, `services`, `sms`, `reports` |
| Administration | `users`, `audit-logs`, `settings`                                                |
| Account menu   | `profile`, `settings`, and sign out of preview to `/login`                       |

The selected item is marked in the sidebar. The compact state retains tooltips and accessible link names. The mobile drawer dismisses with Escape, on overlay interaction, and on navigation. The header also provides translated module search, synthetic ID/name search, notification categories with read actions, and the language selector. Search result URLs contain known synthetic IDs only. Free-form search text is held in component state. Signing out closes the development context and returns to sign-in.
