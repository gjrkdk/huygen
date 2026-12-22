# Turning developer activity into time suggestions

Researched 2026-12-21 for the next suggestion sources after the calendar (spec 11): GitHub and Linear, named in `docs/context.md` section 6. A calendar event has a start and an end; a commit, pull request, review, comment or issue status change has only a timestamp. This document checks how existing products and tools get from such activity to a duration, which timestamps GitHub and Linear expose, and what evidence exists for the accuracy of drafted timesheets. It ends with options for Huygen and a recommendation. Where a page refused to load, or a vendor does not say how it decides a duration, that is stated. Two independent reviews of the same question were compared with this note afterwards; every claim taken from them was checked against its primary source before it was added.

## Huygen today, for reference

- Calendar suggestions are computed per day from the provider when asked, for the requested date and the 7 days before it (`suggestedDaysBefore = 7` in `packages/domain/src/tracking/calendar/calendar-suggestions.ts`).
- An event is suggested only when it is not all-day, not declined, not marked free, at most 24 hours long, and does not overlap a time entry with a start and end that the user already has (same file, `isSuggestible`).
- A decision (`approved` or `ignored`) is stored per user, provider and event id (`calendar_decisions` in `packages/db/src/schema.ts`). A project choice is remembered per recurring series or per hashed title (`calendar_choices`) and pre-fills the next suggestion.
- The MCP server already has `list_calendar_suggestions`, `approve_calendar_suggestion`, `ignore_calendar_suggestion` and `log_time` (`packages/api/src/mcp-calendar.ts`, `packages/api/src/mcp-writing.ts`).

## Tempo Timesheets (Jira)

- My Work shows suggestion cards from Google and Microsoft calendars, Jira, VS Code and JetBrains. Calendar, Jira and VS Code activities are shown "in 15-minute increments"; when logged or planned work overlaps a suggestion, "the actual remaining time for the activity is displayed" (Tempo automation).
- GitHub: a GitHub admin installs the Tempo Time Tracking app in the organization, optionally limited to some repositories, and each member connects their account. The app reads the Create, Push, Commit and Pull Request webhook events "to estimate how much time is spent working on coding tasks for the work item". Only github.com is supported. Jira keys in commit messages link the work to an issue (GitHub suggestions). The page does not say how the duration is estimated.
- VS Code: on each file save and each git commit or checkout, the extension posts "the current branch name, timestamp, and a commit message" to the Tempo API. The branch or commit message should contain a work item key (VS Code extension). How duration follows from these events is not documented.
- Claude Code (early access via TempoLab): a `UserPromptSubmit` hook sends one signal per prompt with `source`, `trigger`, `groupId` (the git branch of the working directory, or the session title), a UTC `timestamp` and `searchStrings`. "Suggestions are per branch or session, not per prompt", and they stay until the user accepts, edits or deletes them (Claude Code page). The duration rule is not documented.
- AI predicts missing issue keys on cards from worklogs, calendar titles and descriptions, Jira summaries and historical logged time across Tempo users (AI FAQ).
- Jira suggestions are on by default. An admin can switch the default off for the organization, but a user's own provider filter overrides it, and disabling "does not remove the suggestions" (enabling and disabling Jira suggestions).
- Expanding: with the calendar setting Expand suggestions on, an activity grows into the empty time next to it. A meeting is never resized. Activities expand only inside the working day, set by the user's working hours and workload scheme, and only on past days and today, not on weekends, holidays or future days. Two activities next to each other meet in the middle, the first one grows back to the start of the working day and the last one to its end, and an activity grows up to a meeting but not across it. A suggestion that is the only item on its day keeps its original size. Suggestions from Jira, GitHub, GitLab, Bitbucket and the VS Code and IntelliJ extensions expand (logging time to your activities). So Tempo fills free working time around activity; it does not measure it.
- Retention: suggestions are kept for up to 42 days, and disconnecting a provider purges its suggestions (Tempo automation).

Sources:
- https://help.tempo.io/timesheets/latest/what-is-tempo-automation
- https://help.tempo.io/timesheets/latest/github-suggestions-for-tempo-timesheets
- https://help.tempo.io/timesheets/latest/vs-code-extension-for-tempo-timesheets
- https://help.tempo.io/timesheets/latest/claude-code
- https://help.tempo.io/timesheets/latest/artificial-intelligence-faq
- https://help.tempo.io/timesheets/latest/enabling-and-disabling-jira-suggestions-in-activit
- https://help.tempo.io/timesheets/latest/logging-time-to-your-activities

Not confirmed: how Tempo sets the original size of a card from GitHub webhooks, VS Code saves or Claude Code prompts, before any expanding. None of the pages says, and we found no Tempo source that does. The field list on the Claude Code page renders as a broken table, so it may be incomplete.

## Timely (Memory and AutoSheet)

- Memory is a desktop app that records "the specific web or desktop app you worked in, with a title of the document or page you visited". The timeline is "100% private to you" and memories "cannot be viewed by anyone on your account" (Memory 101).
- Raw Memory data holds only details "from the active browser window/tab or app window" (fundamentals of AI tools).
- AutoSheet: "The Memory app captures your computer activity, and your connected calendar and integrations add meetings and tasks." Each morning it analyses the previous day, "groups your activity into time entries" and picks a project, tags and a note from the user's history. The result is "a Private draft that only you can see", which the user reviews and submits (AutoSheet).
- Accuracy depends on training: "Timely AI needs to be trained before it can start drafting your time entries accurately", and "The more hours you log using tracked memories, the more accurate Timely AI's draft entries will become" (fundamentals of AI tools).
- In the classic flow, overlapping memories do not add time: memories in the same period do not change the logged total (logging hours using Memory).
- June 2026: AutoSheet shows "selectable empty time slots between activities", so untracked periods can be assigned to a project; Memory can mark apps as idle-exempt for "long compiles, video calls, or document reading sessions" (changelog 2026-06-01).
- GitHub: the integration is live. It records pushed commits, comments on pull requests and issues, review comments, the opening, updating and closing of pull requests, and the creation of branches and tags, and it groups events that fall within 20 minutes of each other. Commits are recorded from public repositories for everyone, and from private repositories only for their owner or admin (GitHub integration).

Sources:
- https://www.timely.com/help/handbook/autosheet/memory-101/
- https://www.timely.com/help/handbook/autosheet/timely-autosheet/
- https://www.timely.com/help/handbook/classic/fundamentals-of-ai-tools/
- https://www.timely.com/help/handbook/classic/logging-hours-using-memory/
- https://www.timely.com/changelog/2026-06-01-project-templates-autosheet-memory-improvements/
- https://www.timely.com/help/handbook/integrations/github/

Not confirmed: how AutoSheet decides the length of a drafted entry, how long a group of GitHub events counts for, how it deduplicates a calendar event against computer activity, and the idle threshold of Memory. A third-party summary mentioned about 15 minutes of idle time; the Memory 101 page does not state it.

## WakaTime

- Editor plugins send a heartbeat when the file changes, on save, and "every 2 mins of typing in the same file". Plugins "only track when you're typing in your editor"; reading counts only if the cursor moves, the file changes or the user clicks in it (FAQ).
- "Heartbeats are joined into durations based on your timeout preference." The keystroke timeout is "the maximum time allowed between durations"; "15 min timeout (default)". Example from the FAQ: 2 minutes typing, a 13-minute break, 1 minute typing gives 3 minutes with a 10-minute timeout and 16 minutes with 15 or 30, because "the timeout preference only affects time between heartbeats not surrounding". So no time is added before the first or after the last heartbeat.
- The FAQ advises contractors to raise the timeout "to capture all your billable hours".
- A heartbeat carries `entity` (file path or domain), `time`, `project`, `branch`, `language`, `is_write` and more. The Durations endpoint takes a `timeout` parameter that defaults to the user's preference (developer docs). "Only file paths are sent, not file contents", and branch names and file names can be hidden (FAQ).
- wakatime-cli is BSD-3-Clause and has an `api_url` setting plus `[api_urls]` to send heartbeats to other servers (wakatime-cli USAGE). Wakapi (MIT) is a self-hosted, "partially compatible" WakaTime backend that uses the same plugins (Wakapi README).

Sources:
- https://wakatime.com/faq (anchors `#accuracy`, `#timeout`, `#data-collected`)
- https://wakatime.com/developers
- https://github.com/wakatime/wakatime-cli/blob/develop/USAGE.md
- https://github.com/muety/wakapi

## Clockify

- The GitHub integration is a browser-extension button: it "will automatically appear in all Github issues and merge requests", picks up the issue name and starts a timer. Self-hosted GitHub needs its domain added in the extension settings (GitHub time tracking page).
- The desktop Auto tracker "creates a new record every time you switch to a different application, browser tab, or document" and records items viewed "for more than 10 seconds" (the page also mentions a 60-second default after installation). Data is stored locally, only the user sees it, and records "aren't automatically added to your timesheet"; the user converts them by hand (Auto tracker).
- Idle detection keeps the timer running but treats the idle minutes as idle; the user then discards or keeps them (idle detection).

Sources:
- https://clockify.me/github-time-tracking
- https://clockify.me/help/apps/auto-tracker
- https://clockify.me/help/time-tracking/idle-detection-reminders

Not confirmed: a Clockify Linear integration; we did not find a Clockify page for one.

## Toggl Track

- Activity Timeline in the desktop app is kept "on the local machine for the last 30 days"; teammates and admins cannot see it. Activity is grouped dynamically (consecutive activity in one app) or into "fixed 15-minute blocks lined up with the clock". In Auto mode "Your activity is sent to Toggl AI so it can draft your time logs", the drafts are stored on Toggl's servers, and "Nothing is logged until you approve the drafts, unless you turn on Log drafts automatically" (Activity Timeline).
- GitHub: a native integration (beta) turns chosen repositories into Toggl projects, "with issues as tasks and labels as tags", and links pull requests to the tasks they mention; the browser extension starts a timer from an issue or pull request. Nothing is derived from commits (GitHub page).
- Linear: Linear projects become Toggl projects and "issues become tasks named with their identifier, like ENG-123"; status, assignee, labels and due dates come along, changes "show up within 15 minutes", and "Toggl only reads from Linear" (Linear page).

Sources:
- https://docs.toggl.com/desktop-activity-timeline
- https://toggl.com/track/github-time-tracking/
- https://toggl.com/product/track-time-linear

Not confirmed: how Toggl AI sets the duration of a draft, and whether the Linear integration ever creates time without a timer.

## Harvest

- GitHub: "The Harvest extension adds a Track time button to issues and pull requests" and puts a link to the issue or pull request in the entry's notes (GitHub integration page).
- Linear: the extension adds a Start timer button to the issue sidebar, or the user enters a duration or start and end; it does not work in the Linear desktop app (Linear integration page).
- Neither integration creates time from activity.

Sources:
- https://www.getharvest.com/integrations/github
- https://www.getharvest.com/integrations/linear
- Harvest help, "Linear: Track time from Linear issues": https://support.getharvest.com/hc/en-us/articles/28496481447565 (returned 403 to our fetch, as other Harvest help pages did before)

## Everhour

- GitHub: controls "appear directly in the GitHub interface" through the browser extension; repository names and issue titles are synced. Everhour asks for full repository access because GitHub OAuth apps have no issues-only permission, and says "We never, ever download or modify your code" (GitHub integration page).
- Linear: "Track time using the timer or log time manually"; all active projects and their issues are synced; status is only a report column (Connecting with Linear).

Sources:
- https://everhour.com/integrations/github
- https://support.everhour.com/article/606-connecting-with-linear

## 7pace Timetracker

- Now an Appfire product for Azure DevOps and GitHub, also on the Atlassian Marketplace since January 2025 (Appfire newsroom). We did not find documentation of any automatic, activity-based duration, and did not look further.

Sources:
- https://appfire.com/newsroom/7pace-timetracker-atlassian-marketplace

Not confirmed: the newsroom page was seen in search results only, not fetched. Nothing about 7pace's duration rules was verified.

## Linear

- Linear has no time-tracking field in its API schema: the `Issue` type has `estimate: Float`, "The numeric estimate in the team's configured scale", with T-shirt sizes stored as 1, 2, 3, 5 and 8 (schema). Estimates are points, not hours.
- Issue timestamps (schema descriptions): `createdAt`; `startedAt`, "Time the issue entered a started status. Cleared when moved back to triage, backlog, or an unstarted status"; `completedAt`, "Time the issue entered a completed status"; `canceledAt`; `startedTriageAt`, `triagedAt`; `addedToCycleAt`, `addedToProjectAt`; `updatedAt`.
- `Issue.history` records "updates to its properties and relations", with previous and new values. Each `IssueHistory` entry has `createdAt`, `actorId` ("Null for some automated or integration changes"), `botActor`, `fromStateId`/`toStateId`, `fromAssigneeId`/`toAssigneeId`, `fromEstimate`/`toEstimate` and more. `Issue.stateHistory` gives the same as intervals: the periods the issue spent in each status, oldest first, where re-entering a status starts a new interval and an interval without `endedAt` is still open (schema). Either of the two shows when the issue entered In Review or left In Progress for a second time; `startedAt` only holds the latest start.
- Rate limits: up to 2,500 requests per hour per user with an API key and 5,000 per hour for an OAuth app, with higher limits on larger plans (rate limiting).
- Insights defines Cycle Time as "Time from issue start to completion" and Lead Time as "Time from issue creation to completion" (Insights).
- Time-tracking partners listed by Linear: Harvest, Everhour, TrackingTime, all timer-based (integrations directory).
- Access: personal API keys or OAuth2 at `https://api.linear.app/graphql`; scope `read` is always present (GraphQL, OAuth). Webhooks for issues and comments carry `action`, `createdAt`, `data` and `updatedFrom` with the previous values, need a "publicly accessible HTTPS, non-localhost URL", and only workspace admins or OAuth apps with the `admin` scope can create them (webhooks).

Sources:
- Linear SDK schema: https://github.com/linear/linear/blob/master/packages/sdk/src/schema.graphql
- https://linear.app/docs/insights
- https://linear.app/integrations/harvest, https://linear.app/integrations/everhour, https://linear.app/integrations/trackingtime
- https://linear.app/developers/graphql
- https://linear.app/developers/oauth-2-0-authentication
- https://linear.app/developers/webhooks
- https://linear.app/developers/rate-limiting

Not confirmed: the estimate scales on https://linear.app/docs/estimates (the page renders client-side and returned no text to our fetch; a search summary lists exponential, Fibonacci, linear and T-shirt). The three integration pages were seen in search results only, not fetched.

## Commit-gap tools

All of these group one author's commits into sessions: a gap below a threshold continues the session, a larger gap starts a new one, and the first commit of a session gets a fixed or estimated credit because the work before it is invisible.

| Tool | Max gap | First-commit credit | Source of the numbers |
| --- | --- | --- | --- |
| git-hours (kimmobrunfeldt, Node) | 120 min | 120 min | README and `src/index.js`: `maxCommitDiffInMinutes: 2 * 60`, `firstCommitAdditionInMinutes: 2 * 60` |
| git-hours (goodmagma, fork) | 120 min | 120 min | same defaults in its `src/index.js` |
| git_time_extractor (rietta, Ruby) | 3 hours (`-s`, session duration) | 30 min (`-e`, initial effort), plus 30 min per merge (`-m`) | readme |
| git-time (vmf91, npm) | 90 min (`--max`) | 25 min (`--min`) | README |
| gitcount (muety, Go) | below 2 hours | 3 times the average gap between commits in all sessions | README |
| clockout (dingbat, Ruby) | 120 min (`time_cutoff:120` in `lib/clockout.rb`) | estimated from diff size and the author's diffs-per-hour rate (`estimation_factor:1.0`); `clock in` and `clock out` give exact anchors | readme and source |

- git-hours' README says "smaller or equal" to the threshold continues a session, but the code tests `diffInMinutes < config.maxCommitDiffInMinutes`, and the total is `Math.round`ed to whole hours.
- git_time_extractor's readme quotes a user: the tool "overestimates a bit because it does not compensate for meals or mid-session breaks".

Sources:
- https://github.com/kimmobrunfeldt/git-hours (README, `src/index.js`)
- https://github.com/goodmagma/git-hours (README, `src/index.js`)
- https://github.com/rietta/git_time_extractor (readme.md)
- https://github.com/vmf91/git-time (README; npm package `git-time` points to this repository)
- https://github.com/muety/gitcount (README)
- https://github.com/dingbat/clockout (readme.md, `lib/clockout.rb`)

## GitHub timestamps

- Commits carry an `author` and a `committer`, each with a `date` (REST commits schema). Both come from the committer's machine and can be set with `GIT_AUTHOR_DATE` and `GIT_COMMITTER_DATE` (git-commit docs), so they are evidence, not proof.
- `git rebase` uses the current time as committer date unless `--committer-date-is-author-date`; it keeps the original author date unless `--reset-author-date` (git-rebase docs). GitHub's "Rebase and merge" "Always updates the committer information and creates new commit SHAs". "Squash and merge" combines the commits into one, and "You lose information about when specific changes were originally made" (about merge methods). The author date of the branch commits is the best anchor; the default branch alone is not enough after squash merges.
- List commits filters with `since` ("results that were last updated after the given time") and `until`, and by `author` (REST commits).
- Push webhook: `commits` holds at most 2048 commits, each with `timestamp` ("The ISO 8601 timestamp of the commit") and `distinct` (webhook payloads; GitHub OpenAPI schema `webhook-push`). The time of the push itself is the delivery, not a field.
- Pull requests have `created_at`, `updated_at`, `closed_at`, `merged_at` and `draft`; reviews have `submitted_at` (OpenAPI schemas `pull-request`, `pull-request-review`). The issue timeline has `ready_for_review`, `convert_to_draft`, `head_ref_force_pushed`, `merged`, `reviewed` and `commented` events with `created_at` (issue event types).
- Branch creation: the `create` webhook has `ref`, `ref_type`, `master_branch`, `description` and `pusher_type`, and no timestamp field (webhook payloads). The first commit on the branch is the practical start anchor.
- Events API: "Only events created within the past 30 days will be included", up to 300 events, and "event latency can be anywhere from 30s to 6h" (events). Unusable for today's suggestions; fine as a backfill check. Since 7 October 2025 push events in this API no longer carry commit summaries or counts (changelog of 8 August 2025), so each push needs a second request for its commits.
- Polling is cheap: an authorized conditional request with an `ETag` that is answered with 304 does not count against the primary rate limit (best practices).
- There is no server-side push time per commit: the `pushedDate` field of a commit in the GraphQL API is deprecated and listed as no longer supported since 2023-07-01, although the public schema still declares it (breaking changes). Commit dates are what the committer's machine claimed, so the time Huygen first saw a commit is worth storing next to them.
- Access: an OAuth app needs `repo` for private repositories, which "Grants full access to public and private repositories including read and write access to code" (OAuth scopes). GitHub Apps "use fine-grained permissions, give the user more control over which repositories the app can access, and use short-lived installation access tokens", and have "built-in, centralized webhooks" (GitHub Apps vs OAuth apps). Read-only Contents covers `push` and `create`; read-only Pull requests covers `pull_request` and reviews; Issues covers `issue_comment` (webhook payloads).
- A self-hoster can register their own GitHub App from a manifest: they "only need to follow a URL and name the app" (manifest flow). Webhooks need a URL GitHub can reach; behind NAT only polling works.
- Rate limit: 5,000 requests per hour per user for REST (rate limits).

Sources:
- https://docs.github.com/en/rest/commits/commits
- https://git-scm.com/docs/git-commit (Commit information)
- https://git-scm.com/docs/git-rebase
- https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github
- https://docs.github.com/en/webhooks/webhook-events-and-payloads
- https://github.com/github/rest-api-description (`api.github.com.json`, schemas `webhook-push`, `pull-request`, `pull-request-review`)
- https://docs.github.com/en/rest/using-the-rest-api/issue-event-types
- https://docs.github.com/en/rest/activity/events
- https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps
- https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps
- https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest
- https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
- https://github.blog/changelog/2025-08-08-upcoming-changes-to-github-events-api-payloads/
- https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api
- https://docs.github.com/en/graphql/overview/breaking-changes

Not confirmed: whether the push payload's per-commit `timestamp` is the author or the committer date; whether a pull request's original commits stay listed after a squash merge and branch deletion.

## Other approaches

- Git Time Metric: editor plugins call `gtm record` for the file being edited, and on commit the time is stored in the repository itself as git notes under `refs/notes/gtm-data`. Nothing runs on a server (README, editor plugins wiki).
- LinearB defines coding time as the time from the first commit on a branch to the creation of the pull request, or to ready for review when the pull request starts as a draft. An organization can let it start when the Jira issue moves to In Progress instead. This is elapsed time for delivery metrics, not hours worked (coding time metric, Jira-based coding time).
- Claude Code exports an OpenTelemetry metric `claude_code.active_time.total` in seconds, split by `type` into `user` for keyboard interaction and `cli` for tool execution and AI responses. The export is opt-in (monitoring usage). It is a ready-made split between human attention and agent running time.
- ntimer is a hosted timer that a coding agent starts and stops itself through MCP (ntimer.app).
- Quanta offers an MCP server over its time tracker. Claude fills the timesheet from the calendar, from commits or from its own session transcripts; the combining is done by Claude, not by Quanta, and the transcript route works in Claude Code only (Quanta blog).
- ABA Formal Opinion 512 on generative AI (29 July 2024): a lawyer who bills by the hour must bill for the time actually spent, also when the tool made the work faster. It is the only formal rule we found on billing AI-assisted work by the hour.

Sources:
- https://github.com/git-time-metric/gtm
- https://github.com/git-time-metric/gtm/wiki/Editor-Plugins
- https://linearb.helpdocs.io/article/8r4q5ipyzn-coding-time-metric
- https://linearb.helpdocs.io/article/j9toje81cb-jira-based-coding-tim
- https://code.claude.com/docs/en/monitoring-usage
- https://ntimer.app/
- https://quanta.is/blog/logging-time-from-claude
- ABA Formal Opinion 512: americanbar.org returned 403 to our fetch; read through the Wayback capture of the ABA's own PDF, https://web.archive.org/web/20250427144105id_/https://www.americanbar.org/content/dam/aba/administrative/professional_responsibility/ethics-opinions/aba-formal-opinion-512.pdf

Not confirmed: how agencies bill agent-assisted work in practice. We found vendor blogs and opinion pieces, no survey.

## Accuracy evidence and complaints

- No vendor above publishes an accuracy figure for drafted or suggested time. Timely says drafts need training and improve with use (see Timely).
- Hönel et al., ICSE 2018 poster, about 1,650 repositories and 80k commits: "shortcomings in automatically deducing spent time from commit timestamps using git-hours", default settings gave distorted time; their best-working settings were 480 minutes with filtering, and 30-minute sessions gave the most normally distributed time. They compared distributions, not logged hours.
- Stenzel, master thesis (FAU Erlangen, January 2026), refines a per-commit time algorithm on Git and GitHub metadata. Its accuracy requirement scores 0 because "MAPE requires external ground truth (real time worked)", and "ground truth working hours are typically not available for public repositories". It notes that one commit "may represent minutes or days of work".
- Robles et al., MSR 2014 (OpenStack): effort estimated from commit activity, calibrated with a survey of more than 100 developers, "with bounded margins of error". It estimates effort in person-months for a project, not hours for a day. The 2022 extension (arXiv) tunes the full-time threshold with developer feedback.
- Claes et al., ICSE 2018: work-hour patterns from commit timestamps vary so much that using them "requires establishing baselines at the level of individuals".
- Flint, Chauhan and Dyer (2022) checked about 54 million commits: almost 50 thousand had timestamps that were suspiciously old, many written by tools such as git-svn, and more than 80 thousand had a parent commit newer than the commit itself. Their guideline is to verify timestamps and reject the suspicious ones.
- Complaints: Tempo's idea "Setting to disable the new Activity feed" (24 votes, March 2021): "the suggested activities are not relevant"; shipped as an admin default in November 2022, which users can still override.

Sources:
- Hönel, Ericsson, Löwe, Wingkvist, poster: https://zenodo.org/records/7754331/files/ICSE_Poster_2018_poster_50.pdf
- Stenzel 2026: https://oss.cs.fau.de/wp-content/uploads/2026/04/Stenzel_2026.pdf
- Robles et al. 2014: https://bura.brunel.ac.uk/handle/2438/12044
- Robles et al. 2022: https://arxiv.org/abs/2203.09898
- Claes et al. 2018: https://arxiv.org/abs/1802.05084
- Flint, Chauhan, Dyer 2022: https://arxiv.org/abs/2209.04511
- https://ideas.tempo.io/ideas/T-I-846

Not confirmed: any study that compares activity-derived hours with real timesheets. We found none.

## What the research says, in short

1. No product we checked presents a commit-derived duration as fact. Harvest, Clockify, Everhour and Toggl use GitHub and Linear only to name the work (timer buttons, synced issues). Tempo, Timely and Toggl AI produce drafts the user must approve. None documents how the first length of a draft is derived; Tempo does document how a draft then grows into free working time, and Timely groups GitHub events within 20 minutes.
2. Where durations are documented they come from dense signals: WakaTime heartbeats every 2 minutes, joined within 15 minutes; Toggl and Tempo 15-minute blocks. Sparse signals like commits need a guessed first-commit credit, and the defaults differ from 25 to 120 minutes.
3. Nobody has validated commit heuristics against logged hours.

## Options for Huygen

| | Accuracy | Privacy | Setup | Fit with calendar flow | Self-hosted |
| --- | --- | --- | --- | --- | --- |
| A. Commit-gap sessions | Low for one person and day; the first-commit credit is a guess, breaks are counted, review and thinking time is missed | Needs commit metadata of private repos | GitHub App or token per user | Medium: produces blocks with start and end, but they overlap meetings | Fine with polling |
| B. Start and end anchors | Very low as duration: In Progress to Done spans days and parallel issues | Same as A, plus Linear | GitHub and Linear | Poor: one span per issue, not per day | Fine with polling |
| C. Activity as project hint in free time | Duration is as good as the working-hours window and the calendar; project choice is well supported by activity | Same data as A, only used to label | GitHub and Linear, plus working hours | High: same day view, same approve and ignore, same remembered choices | Fine with polling |
| D. Editor heartbeats | Highest for coding time; misses meetings, review in the browser, thinking | File paths and branches on every heartbeat | Every member installs a plugin | Medium: needs joining into blocks first | Good: wakatime-cli can point at any `api_url`, as Wakapi shows |
| E. Coding agents report sessions | Exact for the agent session; not the same as human time | Only what the hook sends | One hook per member | High: a session is an event with start and end | Good, but needs an HTTPS endpoint |
| F. Daily draft combining sources | As good as its parts | As its parts | As its parts | It is the day view of the existing suggestions | As its parts |

- A. git-hours with defaults gives a 2-hour credit to every session start, so one commit after lunch becomes 2 hours. Meetings between two commits are counted twice next to the calendar suggestion. Huygen would have to subtract calendar time anyway, which ends up as C.
- B. Linear's `startedAt` is reset when an issue moves back, and only `history` shows the real transitions. Capping to working hours still leaves the problem that three issues In Progress on the same day share the same hours.
- C. The day is the member's working hours minus calendar events (suggested or approved) minus time entries already logged. Each remaining gap that contains GitHub or Linear activity becomes a suggestion: the project from the activity (repository or Linear project mapped to a Huygen project, remembered like `calendar_choices`), the note from issue and PR titles, the evidence shown as a list. A gap with activity for two projects is split at the switch between them. Timely's "empty time slots between activities" and Tempo's Expand suggestions setting have the same shape; Tempo fills all free working time around the activity, see Tempo.
- D. Huygen would not need its own plugin: accepting WakaTime-format heartbeats on a Huygen endpoint lets existing plugins report to it through `[api_urls]`, and the 15-minute join is documented. It is a second product surface to maintain, and it measures only typing.
- E. Claude Code hooks fire on `SessionStart`, `UserPromptSubmit`, `Stop` and `SessionEnd`, each with `session_id` and `cwd`, and a hook can be of type `http`, posting the JSON to a URL (Claude Code hooks). Tempo already does this with `UserPromptSubmit`. ntimer and Quanta show agents logging through MCP in practice, but there the agent has to decide to make the call, while a hook fires by itself. Claude Code's own `active_time` metric already separates user time from agent time. Whether agent time is billed as the developer's time is a product question, not a technical one.
- F. AutoSheet and Toggl Auto mode are this. For Huygen it is a presentation of the suggestion lists (calendar, activity, agent) for one day, with one approve-all, not a new source.

Sources (for E):
- https://code.claude.com/docs/en/hooks

Not confirmed: Cursor's hook documentation; https://cursor.com/docs/agent/hooks redirected to another domain and we did not follow it.

## Recommendation

Build C first, with GitHub and Linear as sources of project and evidence, not of duration. It reuses the calendar suggestion flow almost as it is (a day, suggestions, approve with project and times, ignore, remembered choices), it never invents time that the calendar or a timer already covers, and its error is visible: the user sees a free block of 2:30 with three commits and a PR review on `acme-portal` and judges it. Fetch activity by polling when the day is opened, as the calendar is, so self-hosted installs behind NAT work. Trim each block to the span of its activity with a short lead-in rather than filling the whole gap, so an empty afternoon is not suggested as work.

Design notes that follow from the sources:

- Keep evidence and duration apart. Show with each suggestion which moments it rests on, and mark how its length was obtained: measured (calendar, timer), reported (agent session) or derived (activity).
- Filling whole free blocks, as Tempo does, belongs behind a setting that is off by default. A middle way is to ask: for a stretch of working time with nothing in it, Huygen asks what it was instead of guessing.
- Learn the lead-in per member from the corrections they make, instead of one fixed credit for everyone.
- Fetch the commits of a pull request while it is open, because a squash merge removes their dates from the default branch. Store the time Huygen first saw each moment next to the time the source claims.
- Let the member choose which repositories and Linear teams are read. Raw moments are visible to that member only and are deleted after a fixed period, as Tempo does after 42 days.
- Agent running time is its own kind of time and is never added to a member's hours automatically: two sessions in parallel would count one hour twice. Each prompt the member sends is a moment of their own activity.
- Record the difference between the suggested and the approved length per source. No published accuracy figure exists, so this is the only evidence Huygen will have.

After that, E is the cheapest high-value source and fits the agent-first position: one HTTP hook endpoint gives exact session starts and ends. D only if users ask; it is a WakaTime-compatible endpoint, not a plugin. A and B are not worth building as duration sources. F follows on its own once there are two or more lists.

## Open decisions for the product owner

1. Coverage: does an activity suggestion cover only the span of its activity plus a lead-in (honest, but misses thinking and reading time), the same plus a question about each empty stretch of working time, or the whole free gap it falls in, as Tempo does (complete, but bills time with no evidence)? This sets how much the user must correct and what a client sees as justification.
2. Agent time: is a coding-agent session the developer's billable time (one entry, same rate), a separate entry kind with its own rate per project, or only evidence for C? This decides whether E is a source of hours or of hints.

GitHub access was the third decision. All three reviews advise the same: a read-only token per member with polling, and webhooks at most later on the hosted service. What Huygen stores (titles and commit messages, or only timestamps, repository and links) is left to the spec.

## Fetching a member's moments

Researched 2026-12-21 for the spec that follows: which calls give one member's own moments for a day and the 7 days before it, by polling with a read-only token per member, and how that token is obtained. "Observed on 2026-12-21" marks results of read-only `gh api` GET requests made as the repository owner, with an OAuth token that has the `repo` scope. The GraphQL queries named here follow from the published schemas and were not run.

### GitHub: retrieval

- User events, `GET /users/{login}/events`: the authenticated user also sees their private events. The feed holds at most 300 events of the past 30 days, lags 30 seconds to 6 hours and is "not built to serve real-time use cases" (events). A `PushEvent` now carries only `repository_id`, `push_id`, `ref`, `head` and `before` (event types).
- Observed on 2026-12-21: 89 of the first 100 events were private. The 300 events reached back three days, to 18 December, for an account that also runs coding agents, and a fourth page was refused. A page is not sorted by `created_at`: pushes and branch deletions of 20 December sat between events of 21 December. The newest event was 12 minutes old and `X-Poll-Interval` was 60. A `PullRequestEvent` held `action` (`opened`, `merged` or `closed`), `number` and a pull request object with only `id`, `number`, `url`, `head` and `base`, so no title.
- Commits of a push: `GET /repos/{owner}/{repo}/compare/{before}...{head}` returns them oldest first, 250 per page (commits). Observed on 2026-12-21: for a push to a feature branch of a private repository it returned the commit with its author and committer date, and the push event was about 20 minutes later than the author date, so a push is a moment of its own. The four `CreateEvent`s for new branches had no `PushEvent` beside them and carry no SHA, so commits pushed together with a new branch are not announced as a push.
- Commit search, `GET /search/commits` with `author:LOGIN author-date:FROM..TO`: only the default branch of a repository is searched (searching commits), with 30 search requests per minute and at most 1,000 results per query (search). Observed on 2026-12-21: 86 commits for one day across five repositories, private ones included, while the heads of five feature-branch pushes were not found by `hash:`. After a squash merge the default branch holds only the squash commit, whose author date is the merge time (pull request 302 below).
- Issue and pull request search: `author:`, `commenter:`, `reviewed-by:` and `involves:` (author, assignee, mentions or commenter, so not reviewer) select by person, while `created:`, `updated:`, `closed:` and `merged:` are dates of the issue or pull request, not of the member's comment or review (searching issues and pull requests). Search gives candidates, not moments. With a GitHub App user token a query without `is:issue` or `is:pull-request` gets a 422 (search).
- Per pull request: its commits (at most 250), its reviews in chronological order with `user` and `submitted_at`, and the repository's issue comments with `since` but no author filter (pulls, reviews, issue comments). No endpoint lists one user's reviews or comments across repositories.
- GraphQL `contributionsCollection(from, to)` gives commits only as a count per repository and day (`CreatedCommitContribution.commitCount`), and only commits on the default branch or `gh-pages` count as contributions. It lists opened pull requests and issues with `occurredAt`, only the most recent review per pull request, and no comments (GraphQL schema, profile contributions). Too coarse for moments.
- GraphQL can replace the calls per pull request: `search(type: ISSUE, query: "is:pr involves:LOGIN updated:>=FROM")` with nested `commits` (`authoredDate`, `committedDate`, `authors`), `reviews(author:)` (`submittedAt`) and `comments` (`createdAt`). `Commit.history(since, until, author)` on each pushed `head` replaces one compare call per push (GraphQL schema). The budget is 5,000 points per hour, and a query costs the number of requests needed to fill its connections, divided by 100, with a minimum of 1 (GraphQL limits).
- Smallest set for "my moments on day D" and the 7 days before: (1) one to three pages of user events, for pushes, new branches, pull requests opened, merged and closed, reviews and comments; (2) one GraphQL request with two searches, `involves:` and `reviewed-by:`, for titles and for the commits, reviews and comments of every pull request touched, which also covers what fell out of the 300 events; (3) one commit search, for commits that went straight to a default branch; (4) one GraphQL request for the pushed heads not seen under a pull request. For a member with about 6 pushes, 3 pull requests, 2 reviews and 5 comments a day that is by our estimate 4 to 7 requests per day view, against 5,000 REST requests per hour (see GitHub timestamps) and 30 searches per minute. With REST alone and nothing stored it is one compare per push and three calls per pull request over 8 days, roughly 50 to 100 requests.
- Still missed: commits on a branch without a pull request once their push event is delayed or has left the 300 newest events; commits pushed together with a new branch that never gets a pull request; work that was never pushed; everything in repositories the token cannot read.

### GitHub: squash merges, checked

- Observed on 2026-12-21 in gjrkdk/huygen: pull request 302 was squash merged on 20 December (one commit on `main` with one parent, committed by GitHub, author date within a second of `merged_at`) and its branch is gone (404). `GET /repos/gjrkdk/huygen/pulls/302/commits` still lists the 9 original commits with their own author dates, the first of them is still readable by its SHA, and `refs/pull/302/head` exists. Pull requests 12, 13 and 14, squash merged on 4 and 5 December with their branches deleted, still list their 3, 4 and 3 commits. Pull request 308 has a single commit and shows nothing either way.
- This settles the open point under GitHub timestamps: the original commits can be read through the pull request after the merge, so they need not be captured while it is open.

### GitHub: access in a client's organization

| Method | Reads a client's private repositories when | Read-only | Client admin needed | Token lifetime |
| --- | --- | --- | --- | --- |
| GitHub App, user access token | the app is installed in that organization and on that repository; the token can do only what both the user and the app may (on behalf of a user, user access token) | Yes: Contents, Pull requests and Issues on read | Yes: an owner installs it, or a repository admin if the app asks no organization permissions and owners allow that; a member can only send a request (installing a GitHub App) | 8 hours, refresh token 6 months (user access token) |
| OAuth app | the member authorized it and, where the organization restricts OAuth apps, an owner approved it; restrictions are on by default for new organizations, and an unapproved app gets no private organization data (OAuth app access restrictions) | No: `repo` is read and write, and no narrower scope reaches private code (OAuth scopes) | Only where restrictions are on | 8 hours with a refresh token if the app uses expiring tokens, otherwise until revoked or a year unused (authorizing OAuth apps, token expiration) |
| Fine-grained personal access token | it names that organization as its one resource owner and, by default, an owner approved it; a pending token reads only public data, and outside collaborators cannot use one (personal access tokens, token policy) | Yes: the same three permissions | By default yes; not where the organization dropped approval | Set by the member; organizations cap it at 366 days by default (token policy) |
| Personal access token (classic) | the member can access the repository, also as outside collaborator; an organization can block classic tokens, and under SAML single sign-on the member authorizes the token (personal access tokens) | No: `repo` | No, unless classic tokens are blocked | Expiry optional; revoked after a year without use |

- Truly read-only: the GitHub App and the fine-grained token. Working with no admin of the client: as a rule only the classic token; the other three only in the exceptions the table names.
- From 5 January 2027 newly registered GitHub Apps and OAuth apps get only expiring user tokens: 8 hours, with a refresh token that lasts six months without use and is replaced at every refresh (authorizing OAuth apps). Whichever app Huygen or a self-hoster registers, the token has to be refreshed.
- Fine-grained permissions per call: pull request commits and reviews need Pull requests read, compare and list commits need Contents read, repository issue comments need Issues or Pull requests read (permissions). Private events need the user permission Events read (events).

### Better Auth

- Huygen runs Better Auth 1.7.30 (`packages/domain/package.json`); Context7 served the docs of v1.7.15. Both have built-in `github` (default scopes `read:user` and `user:email`) and `linear` (default scope `read`) providers that exchange the code, refresh at the provider's token endpoint and keep the tokens in the account table (Better Auth docs; installed `github.mjs`, `linear.mjs`).
- The calendar pattern is a second provider id through the `genericOAuth` plugin with `disableSignUp` and `disableImplicitSignUp`, linked with `linkSocialAccount`, tokens in `accounts`, and Huygen's own refresh call to the token URL, which also stores a replaced refresh token (`calendar-connections.ts`, `better-auth.ts` and `identity.ts` in `packages/domain/src/identity`). It carries over to GitHub and Linear with one addition: the plugin's default user info expects an OIDC style endpoint, so `github-activity` and `linear-activity` would each need a custom `getUserInfo` (installed `generic-oauth/index.mjs`). Huygen has no GitHub or Linear sign-in, so the built-in providers with the same two switches are the smaller change; separate ids keep `github` and `linear` free for sign-in later.
- GitHub App: the GitHub provider works with a GitHub App's client id and secret once the app has the account permission Email addresses on read-only (Better Auth docs). A GitHub App ignores scopes; its permissions decide (user access token). The docs still say that OAuth apps get no refresh token, which the GitHub page above overtakes; the provider and Huygen's own refresh both handle one.
- Email: linking fails with `email_does_not_match` unless the provider's address equals the Huygen user's, or `account.accountLinking.allowDifferentEmails` is on, one switch for all providers (Better Auth docs; installed `link-account.mjs`). Huygen relies on that check for sign-in providers and calendars (`packages/api/src/routes/sign-in-providers.ts`, `calendar.ts`). A member's GitHub address, or the one a client gave them in Linear, often differs, so the spec has to decide this.
- Linear's provider reports `emailVerified: false`, and linking an unverified address needs the provider id in `trustedProviders`, where Huygen already lists its calendar ids (installed `linear.mjs`, `link-account.mjs`; `better-auth.ts`).

### Linear: retrieval

- There is no root query for issue history. `history` exists on an issue only and takes paging and `orderBy`, no actor or date filter. `stateHistory` gives intervals (`startedAt`, `endedAt`, `state`) without an actor, so it cannot show who moved the issue (schema).
- Comments the member wrote: `comments(filter: { user: { isMe: { eq: true } }, createdAt: { gte: FROM, lt: TO } })`, each with `createdAt` and `issue`. Issues they created: `issues` with `creator: { isMe: { eq: true } }` and the same `createdAt` filter (schema: `CommentFilter`, `IssueFilter`, `UserFilter`).
- Status changes they made: fetch candidate issues, `issues(filter: { updatedAt: { gte: FROM }, or: [...] })` where the member is assignee, creator or subscriber, with nested `history`, and keep the entries where `actorId` is the viewer's id, `createdAt` is in range and `toStateId` is set. `actorId` is null for some automated or integration changes, so an issue moved by the GitHub integration is not a moment of the member (schema: `IssueHistory`).
- `IssueFilter.activity` (`some: { user: { isMe }, createdAt }`) would select the issues the member acted on in the range directly, but the schema does not describe what an activity is.
- Scope: `read`, which is always present, is enough. Access tokens last 24 hours, and each refresh returns a new refresh token valid for 30 days, so a member who opens no day for 30 days has to connect again (OAuth). On paid plans an admin or owner can switch on approval of third-party apps, after which a member can only request one (third-party app approvals).
- A personal API key is workable: sent as `Authorization: <API_KEY>`, it can be limited to Read and to chosen teams. Admins and permitted members create one, and admins can switch member keys off (GraphQL, API and webhooks). It is a secret the member pastes, outside Better Auth's OAuth flow, and no expiry is documented.
- Cost: 2 to 4 requests per day view. By the documented rule (0.1 point per property, 1 per object, times the page size of each connection) 25 candidate issues with 50 history entries each come by our estimate to roughly 4,400 points, under the cap of 10,000 per query and far below 2,000,000 points an hour for an OAuth app or 3,000,000 for an API key, next to the request limits noted under Linear (rate limiting).

- Added 2026-12-22 while building #318, from the schema and the OAuth page as published that day: a connection, `history` included, comes newest first with `first`. `botActor` names the bot behind an issue, comment or history entry. A comment on the description of an issue has no `issue`; it hangs on `documentContent.issue`. Access is revoked with a POST to `https://api.linear.app/oauth/revoke`, which answers 400 for a token that was revoked already. The queries in `packages/api/src/linear-activity-queries.ts` validate against that schema and were not run against Linear.

### Coding agents in commits

- What the API offers: REST gives `author.login`, `author.type` and the raw `commit.message`; GraphQL `Commit.authors` lists the git author first and then everyone named in a `Co-authored-by` trailer (GraphQL schema).
- Claude Code adds `Co-Authored-By: <model name> <noreply@anthropic.com>` by default; `attribution.commit` changes or hides it (settings reference). Observed on 2026-12-21: a commit of the member in a private repository had a `Co-Authored-By` trailer in `commit.message`, with the member as `author.login`.
- Copilot cloud agent, formerly coding agent: its commits are authored by Copilot with the person who gave the task as co-author, are signed, sit on a `copilot/` branch and link to the session logs (risks and mitigations). Observed on 2026-12-21 in a public commit: `author.login` `Copilot`, `author.type` `Bot`. Here the member is the co-author, so a query by author misses the commit.
- Cursor: the agent can add a "Made with Cursor" trailer to commits and pull requests, on by default, and the user or an enterprise admin can switch it off (git integration page, which cursor.com redirected to docs.grok.com on 2026-12-21).
- Codex: the open-source CLI tells the model to end commit messages with `Co-authored-by: Codex <noreply@openai.com>` when commit attribution is enabled (openai/codex, `world_state.rs`). The configuration reference served on 2026-12-21 does not mention the setting.
- Nothing reliable exists once a trailer is off or stripped: the commit then looks hand-typed wherever the member is the git author, as observed for Claude Code, and a trailer is text anyone can add. Only the mark of the Copilot agent, the bot author, does not depend on a setting of the member. Agent involvement can be a hint, not a basis to add or drop time.

Sources:
- https://docs.github.com/en/rest/activity/events
- https://docs.github.com/en/rest/using-the-rest-api/github-event-types
- https://docs.github.com/en/rest/commits/commits
- https://docs.github.com/en/rest/search/search
- https://docs.github.com/en/search-github/searching-on-github/searching-commits
- https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests
- https://docs.github.com/en/rest/pulls/pulls, https://docs.github.com/en/rest/pulls/reviews, https://docs.github.com/en/rest/issues/comments
- GitHub GraphQL schema: https://docs.github.com/public/fpt/schema.docs.graphql (`ContributionsCollection`, `CreatedCommitContribution`, `Commit`, `PullRequest`, `SearchType`)
- https://docs.github.com/en/graphql/overview/rate-limits-and-node-limits-for-the-graphql-api
- https://docs.github.com/en/account-and-profile/reference/profile-contributions-reference
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-with-a-github-app-on-behalf-of-a-user
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
- https://docs.github.com/en/apps/using-github-apps/installing-a-github-app-from-a-third-party
- https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
- https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps
- https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions
- https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/setting-a-personal-access-token-policy-for-your-organization
- https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/token-expiration-and-revocation
- https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
- Better Auth docs through Context7 (`/better-auth/better-auth`, v1.7.15): `authentication/github.mdx`, `authentication/linear.mdx`, `concepts/oauth.mdx`, `concepts/users-accounts.mdx` and `reference/options.mdx` under https://github.com/better-auth/better-auth/blob/v1.7.15/docs/content/docs/
- Better Auth 1.7.30 as installed in `node_modules`: `@better-auth/core/dist/social-providers/github.mjs` and `linear.mjs`; `better-auth/dist/oauth2/link-account.mjs` and `dist/plugins/generic-oauth/index.mjs`
- Linear SDK schema: https://raw.githubusercontent.com/linear/linear/master/packages/sdk/src/schema.graphql (`Query`, `Issue`, `IssueHistory`, `IssueStateSpan`, `CommentFilter`, `IssueFilter`, `ActivityCollectionFilter`, `UserFilter`)
- https://linear.app/developers/oauth-2-0-authentication
- https://linear.app/developers/graphql
- https://linear.app/developers/rate-limiting
- https://linear.app/docs/api-and-webhooks
- https://linear.app/docs/third-party-application-approvals
- https://linear.app/developers/pagination, https://linear.app/docs/members-roles
- https://code.claude.com/docs/en/settings-reference (entries `attribution` and `attribution.commit`)
- https://docs.github.com/en/copilot/concepts/agents/coding-agent/risks-and-mitigations
- https://cursor.com/docs/integrations/git (served from https://docs.grok.com/build/agents-window/help/integrations/git)
- https://github.com/openai/codex/blob/main/codex-rs/ext/git-attribution/src/world_state.rs
- https://developers.openai.com/codex/config-reference (served from https://learn.chatgpt.com/docs/config-file/config-reference)

Not confirmed:
- GitHub: the real latency of the events feed (only the age of the newest event was seen); whether a GitHub App user token or a fine-grained token receives private events, also from repositories where the app is not installed (the events page names a user permission Events, the permissions page lists Events only for the organization feed); how the commits of a push that creates a branch are best listed; whether `Commit.history(author:)` also matches a co-author; how long the commits of a merged pull request stay listed (seen after 17 days); the cost of the GraphQL queries, which were not run because only GET requests were allowed.
- Linear: no query was run, for lack of a Linear token. Open are what `IssueFilter.activity` counts as activity, the default sort direction of `history` (the pagination page names the field, not the direction), whether changing an issue makes the member a subscriber, whether guests can create API keys or authorize apps (the members and roles page does not say), and whether an OAuth app registered in one workspace can be authorized for a client's workspace.
- Better Auth: a way to allow a different email address for one provider only; we found just the global switch. Nothing was run against GitHub or Linear.
- Agents: the co-author identity Cursor writes (`Cursor <cursoragent@cursor.com>` appears in forum posts only), the commit identity of Cursor's cloud agents, whether Codex attribution is on by default and what commits from Codex cloud look like.
