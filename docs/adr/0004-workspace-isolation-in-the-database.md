# 4. Workspace isolation in the database

Date: 2026-12-03

## Decision

Every table that holds workspace data has a `workspace_id`, a row-level security policy on it, and `FORCE ROW LEVEL SECURITY`. The application connects with a role that does not own the tables and sets the workspace for each transaction. References between workspace tables are composite foreign keys on `(workspace_id, id)`, because foreign keys are not checked against row-level security. The filter in the queries stays; the database is the second net.

One column is a deliberate exception: `credited_time_entries.time_entry_id` has no foreign key to `time_entries`. The table keeps a copy of the entries a credited invoice held, and crediting frees those entries, after which they can be changed or deleted. The copy has to outlive them.

A second exception: `imported_records.record_id` has no foreign key. One row remembers which Harvest record became which client, project, task or time entry, so the column points at one of four tables, named by `kind`. The row keeps its composite foreign keys to the workspace and to its import; a task or time entry deleted after the import leaves its row behind, so a later import does not bring it back; deleting a client or project deletes its row (amendment of 24 December 2026). Undoing an import deletes the import and with it its rows, so the same import can run again. A client, project or task the import created that is still in use outside it (the user's own time, an invoice, a project that stays) is kept, loses its row and from then on is matched by name like any record that was there before.

## Why

A leak between workspaces is the worst failure this product can have, and adding row-level security to an existing schema is far more expensive than starting with it.

## Amendment, 11 December 2026: finding a workspace by its Peppol company

A provider webhook names the provider's company, not a workspace. Like `own_memberships` for signing in, one narrow policy, `own_peppol_company`, lets a transaction that set `huygen.peppol_company_id` read only the workspace row with that company id; a unique index keeps that to one row. Everything after that lookup runs in the workspace as usual, with `workspace_id` in every query.

## Amendment, 12 December 2026: shared reference data

The ECB's euro reference rates are the same for every workspace, so `reference_rates` and `reference_rate_fetches` have no `workspace_id` and no policy. They hold nothing about a workspace, its clients or its people. The application role may only read and add to them; a stored rate is never changed or removed, so an invoice that used it can always be explained.

## Amendment, 15 December 2026: tokens for MCP clients

An MCP client gets its token through the OAuth provider of Better Auth, whose tables (`oauth_clients`, `oauth_consents`, `oauth_access_tokens`, `oauth_refresh_tokens` and the like) are identity tables, as `users` and `sessions` are: they have no `workspace_id` and no policy, because Better Auth reads them before any workspace is known. The workspace is bound in the token instead. When the user allows an app, the consent is stored with the user's workspace as its reference, and every access token carries that workspace in its `workspace_id` claim. A call to `/mcp` is served only when the token's user is still a member of that workspace, and from there it runs in the workspace as usual, with `workspace_id` in every query and row-level security as the second net.

## Amendment, 15 December 2026: connected apps

A token alone no longer opens `/mcp`. When the user allows an app, Huygen stores a connected app in `connected_apps`, a workspace table with its policy as usual: the user, the workspace, the app's client id and the access level the user chose, full access or read only. Every call to `/mcp` looks up that row for the token's user, workspace and client, notes when the app was last used, and serves the call only when the row is there. Revoking an app deletes the row, its consent and its refresh tokens in one transaction, so its next call is refused even while its access token has not expired yet.

## Amendment, 16 December 2026: opening an invitation by its link

A person who follows an invitation link is not yet a member of any workspace. Like `own_peppol_company`, one narrow policy, `own_invitation`, lets a transaction that set `huygen.invitation_token_hash` read only the invitation with that token hash; a unique index keeps that to one row, and the policy is for reading only. Everything after that lookup runs in the invitation's workspace as usual, with `workspace_id` in every query.

## Amendment, 16 December 2026: one account in several workspaces

An account can be a member of several workspaces. The session holds the one it works in: `sessions.current_workspace_id`, on an identity table without a policy, like the rest of `sessions`. It is a pointer, not workspace data, and it grants nothing: every request checks it against the account's own memberships, read through `own_memberships`, and runs in that workspace as usual. When it points at a workspace the account is no longer a member of, the request moves to the workspace the account used last. An account with no membership left keeps its session without a workspace: `GET /v1/session` answers with a null workspace, creating a workspace, accepting an invitation and signing out still work, and every other request is refused with 403 and a message that says so. Each membership records when it was last used, so a new sign in starts in the workspace the account joined or switched to last, and two sessions of one account can work in two workspaces at once.

Listing an account's workspaces reads each membership's workspace name with that workspace set, one at a time; no policy lets a transaction see more than one workspace at once. An MCP app is bound to the workspace of the session that allowed it: the consent's reference and the token's `workspace_id` come from that session, and switching the session later does not move the app.

## Amendment, 16 December 2026: removing and leaving end a membership

Removing a member or leaving a workspace sets `members.ended_at` instead of deleting the row, because time entries and the record of credited time entries point at the membership with `(workspace_id, user_id)` and have to stay. Every query that grants access, from authenticating to listing the team or the account's workspaces, reads only memberships without `ended_at`. Inviting the person again reopens the same row. A unique index allows one owner per workspace, and the owner's membership cannot end.

## Amendment, 18 December 2026: deleting a workspace

The owner deletes a workspace by deleting its row in `workspaces`; every workspace table references it with `ON DELETE CASCADE`, so its data goes in the same statement and a table added later goes with it. The triggers that keep finalised invoices, their lines, their stored PDF and XML and the record of credited time entries unchangeable let a row go only when its workspace no longer exists, which is true only inside that cascade: within a workspace that still exists they refuse as before. The identity tables that point at a workspace without a foreign key are cleared in the same transaction: the consents, access and refresh tokens and OAuth clients whose reference is the workspace are deleted, and sessions that held it get no current workspace, so their next request moves to the workspace the account used last or to none. The workspace's audit records go with it; the deletion leaves no record inside a workspace that no longer exists.

## Amendment, 19 December 2026: deleting an account

Deleting an account keeps its row in `users` as an empty shell, because the time entries and the record of credited time entries of a workspace that stays point at the account's membership there, and the membership points at the user. In one transaction the account's workspaces are read one at a time, as listing them does: a workspace it owns with other members refuses the deletion; a workspace it owns alone is deleted as deleting a workspace does; in every other workspace its membership ends as leaving does, its connected apps are revoked, its open confirmations are deleted and the invitations it accepted get the placeholder address below, without an audit record of their own: the `workspace.member_left` record already says the account went. Then its consents, access and refresh tokens, the OAuth clients it registered, its sessions, password account and verifications are deleted, and the row loses its name, its email address for a unique `deleted-…@deleted.invalid` placeholder that can never sign in, and its terms agreement, and gets `users.deleted_at`. The email address is free for a new account at once. Every name of a person, on the time list, the rates of a project and an invoice, comes from one expression that shows a deleted account as Deleted user. The audit records stay as they were: the application role can only add to them, so an earlier record that names the account's email address, such as an invitation, keeps it.

## Amendment, 19 December 2026: decisions on calendar suggestions

A calendar belongs to a person, not to a workspace, and an event that a person approved or ignored in one workspace is not suggested again in any of their workspaces. So `calendar_decisions` has no `workspace_id`: a row holds the user, the calendar, the event id and whether it was approved or ignored, and nothing else of the event. Like `own_memberships`, one policy, `own_calendar_decisions`, with row-level security forced, lets a transaction that set `huygen.user_id` see and write only that user's rows. The decision and the hour an approval adds are written in one transaction that sets both the workspace and the user. The calendar's tokens are kept by Better Auth in `accounts`, an identity table, under the provider `google-calendar` or `microsoft-calendar`, apart from the account a person signs in with; the decision's `calendar` says which one the event came from.

## Amendment, 20 December 2026: remembered calendar choices

`calendar_choices` remembers, per workspace and user, which project and task a recurring series or a title of a calendar event went to. A title is one choice across all of the user's calendars; a series key carries its calendar (`google`, `microsoft`, or `link` for every calendar link), because a series id belongs to its provider. Besides the policy on `workspace_id`, a restrictive policy keeps each row to its own user, so an owner or admin never sees another member's choices. Its references to `projects` and `tasks` are composite foreign keys like any other. Deleting a project deletes its remembered choices; deleting a task only clears `task_id`, so the remembered project stays. That foreign key is `ON DELETE SET NULL ("task_id")`, a column list Drizzle cannot express: migration 0068 writes it by hand, and the Drizzle schema declares the key without a delete action. Deleting the account deletes its choices in every workspace the account ever joined, like those in `activity_choices`.

## Amendment, 21 December 2026: handled moments of activity

What someone does at a provider such as GitHub belongs to the person as well, so `handled_moments` follows `calendar_decisions`: no `workspace_id`, and one policy, `own_handled_moments`, with row-level security forced, on `huygen.user_id`. A row holds the user and a SHA-256 hash of the provider and the id of the moment, because that id can name a repository and a time. It does not say whether the moment was approved or ignored, since nothing asks. The hour an approval adds is written in the same transaction. Deleting the account deletes its rows.

The tokens of a connection for suggestions are kept in `accounts` as well, under the providers `github-activity` and `linear-activity`, apart from `github`, the account a person signs in with. Only `github` counts as a way to sign in; there is no sign in with Linear. Disconnecting deletes the row and leaves `handled_moments` alone.

## Amendment, 22 December 2026: where activity goes

`activity_choices` remembers, per workspace and user, which project and task a repository, a Linear project or a Linear team goes to, or that it is never suggested, which is a row without a project. It follows `calendar_choices`: the policy on `workspace_id`, a restrictive policy that keeps each row to its own user, composite foreign keys, and migration 0072 writes `ON DELETE SET NULL ("task_id")` by hand. Unlike a title in `calendar_choices`, the name of the place is stored readable, because the profile lists the places that are never suggested. Approving a block or answering a moment question remembers the choice for the most specific place of each of its moments, so a Linear team gets its project from issues without a Linear project. The user can mark as never suggested any place that decides where a block goes, so also the team of issues in a Linear project that has no choice of its own. Deleting the account deletes its choices in every workspace the account ever joined, also those it left, by entering each one in turn.

## Amendment, 22 December 2026: ignored gap questions

A stretch of time belongs to the person and not to a workspace, so `ignored_gaps` follows `handled_moments`: no `workspace_id`, and one policy, `own_ignored_gaps`, with row-level security forced, on `huygen.user_id`. A row holds the user and the start and end of the stretch, readable because they say nothing about the work or the project. Approving a gap question writes no row: the hour it adds has a start and an end, so the stretch is no longer empty. Two approvals at the same moment are kept apart by an advisory lock per user, after which the stretch must still be free of the user's hours. Deleting the account deletes its rows.

## Amendment, 22 December 2026: machines and agent events

A machine is a computer or server whose coding agents report to Huygen for one user, in whatever workspace that user works. So `machines` and `agent_events` have no `workspace_id`, and one policy each, `own_machines` and `own_agent_events`, with row-level security forced, on `huygen.user_id`. An event points at its machine with a composite foreign key on `(user_id, machine_id)`. Owners and admins see neither.

A report carries only the token of the machine, so its user is not known yet. Like `own_invitation`, one narrow policy, `machine_of_token`, lets a transaction that set `huygen.machine_token_hash` read only the machine with that hash; a unique index keeps that to one row, and the policy is for reading only. The report is then written as that user, and only while the machine is not revoked. The token is stored as a SHA-256 hash; revoking a machine deletes the hash and keeps the machine with its events.

`agent_events` is the first activity Huygen stores, because it is pushed and cannot be fetched again. A row holds the agent, its session id, the kind of event, the place, the branch and two times: `reported_at`, what the machine said, which is part of the key so that an event reported twice is stored once, and `occurred_at`, the time that counts, which is the time of receipt when the machine's clock is more than 5 minutes off. Deleting the account deletes its machines, and with them their events.

The prompts of machines where the user types them are moments for activity suggestions. They are read from `agent_events` on every request, together with the answer on the machine, so a changed answer counts at once; approving or ignoring them writes to `handled_moments` like any moment. A place in `activity_choices` can therefore also be a folder.

An agent session has no table: its work stretches and agent time are derived from its events each time they are read, so a rule about stretches counts for everything reported. The id the API gives a session holds the machine, the agent and the agent's own session id, and finds nothing outside the user's own rows. Deleting a session deletes its events. Machines and sessions belong to no workspace, so changing or deleting them writes no record in the audit log, which is kept per workspace.

## Amendment, 22 December 2026: the project of an agent session

An agent session goes to the project remembered for its place in `activity_choices`, so the same session can go to another project in each workspace, or to none, and nothing about a workspace is stored with the session. A folder is a kind of place there too, named after the last part of its path. Choosing a project from a session, or never suggesting its place, writes the row a suggestion would write. The work of a session at a place that is never suggested is left out when sessions are read in that workspace; its events stay. A repository is the same place in whatever case its name is written, because a clone can write it otherwise than GitHub does; `place_id` and `place_name` hold it as it was written when it was last chosen.

## Amendment, 23 December 2026: agent time of other members

Owners and admins see how long the agents of each member worked per project of the workspace, while `agent_events` and `activity_choices` stay closed to everyone but their own user. No policy is widened for this. One use case, `listAgentTime`, reads for an owner or admin as each active member of the workspace in turn, by setting `huygen.user_id`, and gives back only the person, the project and whole minutes. So here the code and not row-level security keeps members apart, and its tests hold it to that: work at a place without a project in the workspace is dropped for everyone but the user, and nothing of a session, place or machine leaves the use case. The period of another member is always whole days in UTC, whatever time zone the request names: with a free time zone, moving the edge of the day minute by minute would tell when someone worked. A person who left the workspace is left out, because their machines go on reporting.

## Amendment, 23 December 2026: booked agent sessions

`agent_session_bookings` remembers which hour a session's day was booked as. A row holds the user, the machine, the agent, the agent's session id and the day, which together are the key, and the hour with its workspace. The key has no workspace in it, because a session is the same work in every workspace of its user and becomes an hour once. Two composite foreign keys with `ON DELETE CASCADE` keep it true without code: deleting the hour, by whoever may, deletes the row, so the day can be booked again, and deleting the machine with its account does too. Deleting a session deletes its rows and leaves the hours; like the rest of a session (ADR 0003), that writes no audit record and is allowed in a workspace that is read only.

The table has the policy on `workspace_id` and a restrictive policy that keeps each row to its own user, like `activity_choices`. Two more policies let a user read and delete their own rows of every workspace, which refusing a second booking elsewhere and deleting a session need; a row is still only written in the workspace of its hour. A session booked in another workspace shows that it was, and nothing of the hour.

## Amendment, 23 December 2026: calendar links

A calendar link is the address of one calendar, which anyone who has it can read. It belongs to the person like a machine, so `calendar_links` has no `workspace_id`, and one policy, `own_calendar_links`, with row-level security forced, on `huygen.user_id`. A row holds the user, the address, the name of the calendar, when it was added and since when it stopped working, if it did. The address is stored readable, as the tokens in `accounts` are, because Huygen has to read the calendar with it; the use cases give only its host and last 4 characters. An error of the database can carry the values of the statement, so a failed insert is replaced by an error without them. Adding locks the user's row, which keeps the limit of 5 links under simultaneous requests. Adding, removing, and taking over the new name of a calendar or whether its link still works when it is read write no record in the audit log and are allowed in a workspace that is read only, like changing a machine, because a link belongs to no workspace. Removing a link leaves `calendar_decisions` and `calendar_choices` alone; deleting the account deletes its links. A decision about an event from a link has `link` as its calendar, not which link, so an event in two links is decided once and stays decided when its link is removed and added again. The events themselves are not stored: what a link gave stays in the memory of the server for at most 5 minutes.

## Amendment, 24 December 2026: deleting a client or a project

A project without time entries and invoice lines, and a client without projects and invoices, can be deleted. The use case locks the row `FOR UPDATE` before it checks, and everything that adds to a project or client locks that row too, so an addition either comes first and refuses the deletion, or finds nothing. Its row in `imported_records` goes in the same transaction: unlike a task or time entry, a client or project is needed to put new hours on, so the next import matches it by name or makes it again. The time entries deleted before it keep their rows, so only new hours come back. Deleting takes the lock of imports first, because an import reads the clients and projects it matches without locking the projects. The remembered choices in `calendar_choices` and `activity_choices` go through their foreign keys, also those of other members, and the audit record says nothing of them.
