# Reading Apple Calendar (iCloud) from a server

Researched 2026-12-23 for the next calendar source after Google and Microsoft: Apple Calendar, meaning calendars kept in iCloud. This note checks which ways exist for a server to read a user's iCloud events, what CalDAV and the iCalendar format require for "the events of a day and the 7 days before it", how other products connect Apple Calendar, which libraries fit, and what each route means for security. It ends with options for Huygen, a recommendation and the decisions left to the product owner.

Claims follow the source that owns them: Apple's support and developer pages, the RFCs, vendors' own help pages and the source code of open source projects. "Observed on 2026-12-23" marks results of our own requests: DNS lookups, unauthenticated HTTP requests to iCloud, and GET requests to public calendar feeds. No Apple account was used, so nothing behind a sign-in was tested; where that leaves a gap, it is listed under "Not confirmed".

## Summary

- There are two routes a server can build today. CalDAV at `caldav.icloud.com` with the Apple Account email and an app-specific password reads everything in the account. A public calendar link is an iCalendar (ICS) feed that anyone with the link can read; it needs no secret of the account.
- Apple documents an OAuth route for iCloud Mail, Calendar and Contacts since October 2025, used by Outlook, but only for "supported third-party apps". We found no public developer documentation; a request form exists behind the Apple Developer sign-in. Sign in with Apple gives name and email only. EventKit runs on Apple devices only.
- An app-specific password cannot be limited to calendars or to reading, as far as Apple documents. It is revoked whenever the user changes their Apple Account password. Apart from Outlook, every product we found that reads iCloud from a server uses it (Cal.com, Morgen, Motion, Akiflow); Calendly stopped offering it to new users in 2024.
- Of the five time trackers checked, only Everhour supports iCloud, and it does so with a pasted ICS link. Harvest, Toggl Track, Clockify and Timely list Google and Outlook only.
- Recommendation: build the pasted ICS link first, as a provider-neutral "calendar link". It is the smallest build, stores no account secret, and also serves Google, Outlook, Proton, Fastmail and Nextcloud. Keep CalDAV with an app-specific password as a second step on demand, and ask Apple for access to the OAuth route in the meantime.

## Huygen today, for reference

- A calendar reader returns events as `id`, `seriesId`, `title`, `allDay`, `startsAt`, `endsAt`, `declined` and `free` (`CalendarEvent` in `packages/domain/src/tracking/calendar/calendar.ts`).
- The Google reader asks for the primary calendar only, with `singleEvents=true`, so Google expands recurring events on its side. It drops cancelled events, reads `declined` from the user's own attendee entry and `free` from `transparency` (`packages/api/src/google-calendar.ts`).
- A suggestion is made only for an event that is not all-day, not declined, not free and at most 24 hours long (`isSuggestible` in `packages/domain/src/tracking/calendar/calendar-suggestions.ts`).
- Connections are OAuth only: a Better Auth generic OAuth provider per calendar, tokens in the `accounts` table, refreshed by Huygen (`packages/domain/src/identity/calendar-connections.ts`). `calendarProviders` is `google` and `microsoft`, with a check constraint on `calendar_decisions`, so a new source needs a migration (`packages/db/src/schema.ts`).
- Tokens are stored as plain text columns. A search of the repository for cipher use found no application-level encryption of stored secrets.
- Decisions are stored per user, provider and event id, and a project choice per recurring series or hashed title. An iCalendar `UID` is stable across reads, so it can serve as event id and series id.

## 1. Ways for a server to read iCloud calendar events

### CalDAV with an app-specific password

- Apple describes the purpose: "App-specific passwords allow you to sign in to your Apple Account in apps made by developers other than Apple", "so that the app can access information like mail, contacts, and calendars that you store in iCloud" (Apple, app-specific passwords).
- Two-factor authentication is required: "To generate and use app-specific passwords, your Apple Account must be protected with two-factor authentication." It is "the default security method for most accounts", and on an account created with it "this extra protection can't be removed" (Apple, app-specific passwords; Apple, two-factor authentication).
- The user creates one at account.apple.com, under Sign-In and Security, App-Specific Passwords, and pastes it into the app (Apple, app-specific passwords).
- Limits: "You can have up to 25 active app-specific passwords." The user can revoke one or all. "Any time you change or reset your primary Apple Account password, all of your app-specific passwords are revoked automatically" (same page).
- Scope: the page names mail, contacts and calendars together and describes no way to limit a password to one service or to reading. Apple's mail settings page tells users to use an app-specific password for IMAP and SMTP (Apple, iCloud Mail server settings). vdirsyncer and tsdav document the same kind of password for contacts at `contacts.icloud.com` (vdirsyncer iCloud page; tsdav README). By these sources a password given for calendars also opens contacts and, where the account has iCloud Mail, mail, with write access.
- Server address: we found no Apple setup page for CalDAV, but the service announces itself in DNS as RFC 6764 describes. Observed on 2026-12-23: the SRV record `_caldavs._tcp.icloud.com` answers `caldav.icloud.com` port 443, `_carddavs._tcp.icloud.com` answers `contacts.icloud.com`, and `me.com` and `mac.com` have the same CalDAV record. There is no TXT record with a path.
- Discovery: RFC 6764 has clients look up the SRV record and then request `/.well-known/caldav`, which the server "MUST redirect" to the real path. Observed on 2026-12-23: `https://icloud.com/.well-known/caldav` redirects to `www.icloud.com` and ends in 404, while a PROPFIND on `https://caldav.icloud.com/.well-known/caldav` and on `https://caldav.icloud.com/` is answered 401. So discovery starts at `https://caldav.icloud.com/` with credentials: `current-user-principal` (RFC 5397), then `calendar-home-set` on the principal (RFC 4791 section 6.2.1), then the calendar collections under the home set.
- The home set is on another host: "The calendar-home-set lives on a per-account partition host (pNN-caldav.icloud.com)", and iCloud "may still return hrefs on caldav.icloud.com" (python-caldav, iCloud profile). An issue there shows the shape `https://p49-caldav.icloud.com:443/<number>/calendars/` (python-caldav issue 730).
- Authentication: observed on 2026-12-23, an unauthenticated PROPFIND gets `WWW-Authenticate: Basic realm="MMCalDav"` and `X-MobileMe-AuthToken realm="MMCalDav"`. python-caldav notes: "Basic, with an app-specific password, is what works". vdirsyncer: "there doesn't seem to be a way to do two-factor auth over the DAV APIs".
- Capabilities: observed on 2026-12-23, OPTIONS on `https://caldav.icloud.com/` lists `calendar-access`, `calendar-schedule` and `calendar-auto-schedule` in the `DAV` header and allows PROPFIND and REPORT.
- Encryption: calendars are readable by Apple's servers also under Advanced Data Protection: "Contacts and calendars are built on industry standards (CalDAV and CardDAV) that do not provide built-in support for end-to-end encryption" (Apple, iCloud data security overview). That setting therefore does not block CalDAV.

### OAuth and Sign in with Apple

- Sign in with Apple has two scopes: "Valid values are `name` and `email`" (Apple, Incorporating Sign in with Apple into other platforms). No calendar scope exists.
- Account and Organizational Data Sharing is Apple's OAuth 2.0 service for "Apple REST services, like Roster API". Its scopes are `edu.users.read` and `edu.classes.read` (Apple, Account and Organizational Data Sharing, Request an authorization). It is for school rosters, not calendars.
- New since October 2025: "For supported third-party apps that access your iCloud Mail, Calendar, and Contacts, you can authorize the app using your Apple Account instead of using an app-specific password" (Apple, app-specific passwords, published 2025-10-08). The user enters their Apple Account email, clicks Allow, and can later remove access under Sign-In and Security, Account Data Sharing. "If an app doesn't support this, you can sign in using an app-specific password instead" (Apple, Access your iCloud Mail, Calendar, and Contacts in third-party apps, published 2025-10-07).
- Microsoft confirms it is OAuth: "You no longer need to create and enter app-specific passwords to access your iCloud data in Outlook apps. Now using the OAuth 2.0 authentication protocol, simply sign in with your Apple Account" (Outlook blog, 2025-10-30). Apple's mail settings page names the same app: "On your PC in Microsoft Windows with Outlook 2021 or later, authorize the app using your Apple Account" (Apple, iCloud Mail server settings).
- Who can use it is not public. We found no developer documentation for this flow: no endpoints, no scopes, no registration steps. Observed on 2026-12-23: `https://developer.apple.com/contact/request/icloud-oauth2` redirects to the Apple Developer sign-in, while a made-up path next to it redirects to the general contact page, so a request form exists at that address behind the sign-in.
- So the expected answer needs one correction. There is no OAuth route a web app can register for on its own, but there is one that Apple grants per app.

### EventKit

- "The EventKit framework provides access to calendar and reminders data so people can create, retrieve, and edit calendar items in your app." Its platforms are iOS, iPadOS, Mac Catalyst, macOS, visionOS and watchOS (Apple, EventKit). It reads the calendar database of the device the app runs on, after the person grants access (Apple, Accessing the event store). A web server cannot use it. It would be the route for a future Huygen app on iPhone or Mac.

### Public and shared calendars

- Private sharing gives no link: "When you share a calendar privately, your invitees must have an Apple Account and use iCloud in order to use the calendar" (Apple, Share a calendar on iCloud.com). A calendar shared with the user does appear in their own account, so the CalDAV route reads it (Motion, All things iCloud).
- A public calendar is a link: turn on Public Calendar, then copy the link. "An invitee doesn't need to be an iCloud user", and "Only the calendar's owner can share and make changes to a public calendar" (Apple, Share a calendar on iCloud.com). On iPhone: "You can also share a read-only version that anyone can view but not change", and "Anyone you send the URL to can use it to subscribe to the calendar using a compatible app" (Apple, Share iCloud calendars on iPhone). On Mac: "People who subscribe to your public calendar can view it, but can't change it" (Apple, Share calendars on Mac).
- It is set per calendar. A user with a work and a private calendar publishes each one separately.
- Apple does not document the address or the content of the feed. Project documentation shows the shape `webcal://pNN-caldav.icloud.com/published/2/<token>` (BoringWindows iCloud page). `webcal` is a provisional scheme at IANA for "Subscribing to calendars in iCalendar format", and "HTTP as a transport protocol is assumed" (IANA, webcal).
- Observed on 2026-12-23, on the 14 public iCloud calendars that the calendaring consortium CalConnect listed on its own website (archived copy of 2022-09-12), fetched as `https://`:
  - The answer is `200` with `Content-Type: text/calendar; charset=UTF-8` and no credentials. The address is about 150 characters long, of which about 107 are the token. Plain `http://` redirects to `https://`. The response carries `X-Robots-Tag: noindex, noarchive`.
  - The feed is the whole calendar: 1,148 events with start dates from 2016 to 2023. A query string with a date range changed nothing. The largest feed was 171 KB for 540 events, about 317 bytes per event, and 37 KB with gzip.
  - Recurring events are not expanded: 186 `RRULE`, 584 `EXDATE` and 154 `RECURRENCE-ID` lines. The client expands.
  - Times are local with a `TZID` (1,131 events), with `VTIMEZONE` components in the feed, or a `DATE` for all-day events (17). None was floating or in UTC.
  - Details are included: `SUMMARY` on every event, `LOCATION`, `DESCRIPTION`, and on one event `ORGANIZER` and two `ATTENDEE` lines with name, email address and `PARTSTAT`. So a public feed can expose the names and addresses of other people.
  - No event had `TRANSP` or `STATUS`.
  - An `ETag` is sent and stays the same between requests, but a request with `If-None-Match` got `200` and the full body again. There is no `Cache-Control`, `Last-Modified` or refresh interval in the feed.
  - The `PRODID` of each feed names a server build, and four different builds appeared across the 14 feeds, while the response headers named one. Our reading: a rendered feed is kept until the calendar changes. That is an inference, not a measurement.

Sources:
- Apple, Sign in to apps with your Apple Account using app-specific passwords: https://support.apple.com/en-us/102654
- Apple, Access your iCloud Mail, Calendar, and Contacts in third-party apps: https://support.apple.com/en-us/121539
- Apple, Two-factor authentication for Apple Account: https://support.apple.com/en-us/102660
- Apple, iCloud Mail server settings for other email client apps: https://support.apple.com/en-us/102525
- Apple, iCloud data security overview: https://support.apple.com/en-us/102651
- Apple, Share a calendar on iCloud.com: https://support.apple.com/guide/icloud/share-a-calendar-mm6b1a9479/icloud
- Apple, Share iCloud calendars on iPhone: https://support.apple.com/guide/iphone/share-icloud-calendars-iph7613c4fb/ios
- Apple, Share calendars on Mac: https://support.apple.com/guide/calendar/share-calendars-icl32362/mac
- Apple, Incorporating Sign in with Apple into other platforms: https://developer.apple.com/documentation/signinwithapple/incorporating-sign-in-with-apple-into-other-platforms
- Apple, Sign in with Apple JS, scope: https://developer.apple.com/documentation/signinwithapplejs/clientconfigi/scope
- Apple, Account and Organizational Data Sharing: https://developer.apple.com/documentation/accountorganizationaldatasharing and https://developer.apple.com/documentation/accountorganizationaldatasharing/request-an-authorization
- Apple, EventKit: https://developer.apple.com/documentation/eventkit and https://developer.apple.com/documentation/eventkit/accessing-the-event-store
- Microsoft, It's now easier to access iCloud Mail, Calendar, and Contacts in Outlook: https://techcommunity.microsoft.com/blog/outlook/it%E2%80%99s-now-easier-to-access-icloud-mail-calendar-and-contacts-in-outlook/4465707
- RFC 6764 (locating CalDAV services): https://www.rfc-editor.org/rfc/rfc6764
- RFC 5397 (current principal): https://www.rfc-editor.org/rfc/rfc5397
- RFC 4791 (CalDAV): https://www.rfc-editor.org/rfc/rfc4791
- python-caldav, `compatibility_hints.py`, iCloud profile: https://github.com/python-caldav/caldav/blob/master/caldav/compatibility_hints.py
- python-caldav issue 730: https://github.com/python-caldav/caldav/issues/730
- vdirsyncer, iCloud: https://vdirsyncer.pimutils.org/en/stable/tutorials/icloud.html
- tsdav README: https://github.com/natelindev/tsdav/blob/main/README.md
- Motion, All things iCloud: https://www.usemotion.com/help/time-management/all-things-calendars/reference-all-things-calendars/all-things-icloud
- BoringWindows, iCloud: https://github.com/yazouv/BoringWindows/blob/main/docs/en/src/agenda/icloud.md
- IANA, webcal: https://www.iana.org/assignments/uri-schemes/prov/webcal
- CalConnect calendar page, archived: https://web.archive.org/web/20220912142738/https://www.calconnect.org/node/422

Not confirmed:
- Who may use Apple's OAuth route, which scopes it has, whether a web app or a server qualifies, and whether its tokens work on the same CalDAV service. Three threads on Apple's developer forums discuss this (850281, 825772 and 850313). A second fetch on 2026-12-23 read 825772 and 850313; 850281 answered 429 and was not read. In both, an Apple engineer points developers to the request form named above, calls the route a pilot programme, and says the form only registers interest so that Apple can notify people when things change. Asked in 850313 about registration, entitlements, limiting access to Calendar and whether the credentials work on the existing CalDAV service, the engineer answers that these are questions Apple cannot answer until the programme is past the pilot stage. Apple staff say nothing in either thread about who is eligible or about web and server apps. One developer reports that the form refuses a free developer account; another, who submitted it in October 2026, had no reply yet later that month (Apple Developer Forums, threads 825772 and 850313: https://developer.apple.com/forums/thread/825772 and https://developer.apple.com/forums/thread/850313).
- Whether Apple supports or forbids a server using CalDAV with an app-specific password. We found no Apple statement either way.
- That one app-specific password works for CalDAV, CardDAV and IMAP alike. Apple's pages and project documentation point that way; it was not tested.
- Whether a Managed Apple Account, as issued through Apple Business Manager, can create app-specific passwords.
- For public feeds: how soon a change shows, whether `TRANSP` and `STATUS` are ever included, and how a declined invitation appears. The observations come from one organization's calendars, whose events run to 2023, and only one event there had attendees.

## 2. CalDAV details for "the events of 8 days on request"

- The query: "Support for the CALDAV:calendar-query REPORT is REQUIRED." A `time-range` filter makes the server return only objects that overlap the range. Its `start` is inclusive, its `end` is not, and both are a "date with UTC time" (RFC 4791 sections 7.8 and 9.9). One REPORT per calendar collection covers the 8 days.
- Recurring events in the filter: "The server MUST expand recurring components to determine whether any recurrence instances overlap the specified time range" (RFC 4791 section 7.4). So a weekly meeting that began years ago is returned when an instance falls in the range.
- Recurring events in the answer: without more, the server returns the stored object: the master with its `RRULE` and `EXDATE`, plus any changed instances as components with a `RECURRENCE-ID`. With the `expand` element "the server MUST expand the recurrence set into calendar components that define exactly one recurrence instance", must return only those in the range, must not return recurrence properties or `VTIMEZONE`, and must convert local times to UTC (RFC 4791 section 9.6.5).
- Does iCloud honor `expand`? python-caldav's table records, from a user's probe of 2026-10-14: "recurring events are found and expanded". A probe five days earlier had said the opposite, because the tester stopped early on an event iCloud refused (python-caldav, iCloud profile; caldav-server-tester issue 24). The same file says of servers in general that "many server doesn't do that", and that the library "does the expand-operation client-side no matter if it's supported or not". Cal.diy sends `expand: true` and falls back to a second request without it when an object comes back without data (Cal.diy, `packages/lib/CalendarService.ts`).
- Conclusion for Huygen: do not depend on server expansion. Ask for the stored objects in the range and expand them in Huygen. The ICS route needs the same code, because a feed is never expanded.
- Time zones: a time is UTC, local with a `TZID`, or "floating", which means the same wall-clock time in every zone (RFC 5545 section 3.3.5). For floating times the server uses the `timezone` element of the request or the calendar's own zone (RFC 4791 section 7.3). The iCloud data we saw used `TZID` with a `VTIMEZONE` throughout.
- All-day events: they "have a DATE value type for the DTSTART property instead of the default value type of DATE-TIME" (RFC 5545 section 3.6.1). Huygen skips them today, so the reader only has to recognize them.
- Declined: an attendee's answer is the `PARTSTAT` parameter on their `ATTENDEE` line, with `DECLINED` among the values (RFC 5545 section 3.2.12). To know which attendee is the user, a client reads `calendar-user-address-set` from the principal (RFC 6638 section 2.4.1). A feed has no principal, so there the user's address has to come from somewhere else.
- Cancelled and free: `STATUS:CANCELLED` marks a cancelled event (RFC 5545 section 3.8.1.11). `TRANSP:TRANSPARENT` marks an event that does not take up time (section 3.8.2.7).
- No primary calendar: an iCloud account has several calendars side by side. Motion describes "the lack of a primary vs. secondary calendar structure" (Motion, All things iCloud). Huygen has to read all event calendars of the account or let the user choose. Subscribed feeds, the Birthdays calendar and calendars of other accounts that the Calendar app shows are not part of the iCloud account (Akiflow, iCloud Calendar).
- Other iCloud behaviour in python-caldav's table: a free-busy query is answered with 400, any `UID` filter in a calendar-query with 412, and time-range searches for tasks do not work. None of these is needed for reading events by time range.
- Rate limits: Apple documents none. Two project pull requests report them. One says iCloud "throttles with a 503 carrying `Retry-After` of about 1,600 s" (icloud-calendar-mcp pull request 17, not merged). The other paces and backs off a whole account once iCloud throttles it (keeper.sh pull request 1244). DAVx5 adds that the SRV records "seem to have problems" at times. Reading on request, a few requests per user per day, is far below the polling those projects do.
- Request count: discovery takes three PROPFIND requests, and the day view one REPORT per calendar. Storing the home set address after the first connection leaves only the REPORT.

Sources:
- RFC 4791: https://www.rfc-editor.org/rfc/rfc4791
- RFC 5545 (iCalendar): https://www.rfc-editor.org/rfc/rfc5545
- RFC 6638 (CalDAV scheduling): https://www.rfc-editor.org/rfc/rfc6638
- python-caldav, `compatibility_hints.py`: https://github.com/python-caldav/caldav/blob/master/caldav/compatibility_hints.py
- caldav-server-tester issue 24: https://github.com/python-caldav/caldav-server-tester/issues/24
- Cal.diy, `packages/lib/CalendarService.ts`: https://github.com/calcom/cal.diy/blob/ae027bb70e694e2d2c44569f398d6cbcee0389b1/packages/lib/CalendarService.ts
- Motion, All things iCloud: https://www.usemotion.com/help/time-management/all-things-calendars/reference-all-things-calendars/all-things-icloud
- Akiflow, iCloud Calendar: https://product.akiflow.com/en/help/articles/1050432-icloud-calendar
- icloud-calendar-mcp pull request 17: https://github.com/icloud-calendar-mcp/icloud-calendar-mcp/pull/17
- keeper.sh pull request 1244: https://github.com/ridafkih/keeper.sh/pull/1244
- DAVx5, tested with iCloud: https://www.davx5.com/tested-with/icloud

Not confirmed: everything iCloud does behind the sign-in. We ran no authenticated request, so discovery answers, `expand`, how a declined or cancelled invitation is stored, and whether `calendar-user-address-set` is filled are known from the RFCs and from other projects only. The throttling figures are single reports, not measurements of ours.

## 3. How other products connect Apple Calendar

Scheduling and calendar products:

- Cal.com: "Log in with Your App-Specific Password and your APPLE ID Email" (Cal.com help). Its open source edition, Cal.diy (MIT), shows how:
  - The Apple Calendar app is the shared CalDAV service with a fixed address, `https://caldav.icloud.com`, and is marked `isOAuth: false`.
  - It takes `username` and `password`, checks them by listing the calendars, and stores both encrypted with a server key (`CALENDSO_ENCRYPTION_KEY`). A failure tells the user: "Please ensure you're using an app-specific password rather than your account password."
  - The shared service uses `tsdav` for the requests and `ical.js` for parsing. It sends a calendar-query with a time range and `expand`, then still walks recurring events itself, at most 365 instances per event, and refuses hourly or shorter rules.
  - It skips events with `TRANSP:TRANSPARENT`. We found no check of attendee status or `STATUS` in that function.
  - `packages/lib/package.json` pins `tsdav` 2.0.3 and `ical.js` 1.5.0, both behind the current releases.
  - A separate generic CalDAV app takes address, username and password, and warns: "A slow Caldav server can cause a slow booking page for you". A third app, ICS feed, takes a list of links, stores them encrypted, fetches each with a plain `fetch` and parses it with `ical.js`.
- Morgen: "It connects to iCloud Calendar over the standard CalDAV protocol", and "The app-specific password is stored encrypted so Morgen can sync your calendar in the background." Its CalDAV guide says "only iCloud and Fastmail are considered fully supported", requires the calendar-query REPORT, and requires that the server "be reachable by the Morgen server over the public internet".
- Motion: "To add an iCloud calendar, first create an app-specific password in iCloud", then enter the iCloud email address and that password. "Motion can read from iCloud but cannot write back to it." Subscribed calendars "will not reflect in Motion".
- Akiflow: "You'll need an Apple Account with iCloud Calendar enabled, two-factor authentication, and an app-specific password." "Sync runs periodically, so it is not instant." It names the confusion users have: "Seeing a calendar in Apple Calendar does not mean it belongs to iCloud."
- Fantastical, a native app: Apple Account email plus an app-specific password, and "you will not be able to connect to iCloud using Fantastical if you don't have two-factor authentication or two-step verification enabled".
- Calendly: in its community forum a reply of 2024-09-20 says "Unfortunately at this time Calendly does not support iCloud synchronization", and a reply of 2024-10-02, written for Calendly, says "while iCloud may no longer be available for new users, it was never our intention to remove the iCloud connection method from existing users". Users in the thread describe their connection as an app-specific password.
- Reclaim: "Currently, Reclaim has full support for Google Calendar and Microsoft Outlook". For iCloud it advises syncing a shared calendar into Google first.
- Outlook is the one product we found on Apple's OAuth route (see section 1).

Time trackers:

| Product | Apple Calendar | How, in their words |
| --- | --- | --- |
| Everhour | Yes, by link | "iCloud and Outlook connect via an iCal/ICS link only." The user turns on Public Calendar and pastes the link. All-day events "are never displayed or synced". |
| Harvest | No | The integrations page lists Google Calendar and Outlook calendar. |
| Toggl Track | No | Calendars are "Google and Outlook"; changes "show up in Toggl within about three minutes". |
| Clockify | No | "Clockify allows you to connect your Google or Outlook calendars", with "view-only access". |
| Timely | No | The integrations handbook lists Google Calendar and Office 365 Calendar. |

Sources:
- Cal.com help, Calendar: https://cal.com/help/quick-start/calendar
- Cal.diy at commit `ae027bb`: https://github.com/calcom/cal.diy/tree/ae027bb70e694e2d2c44569f398d6cbcee0389b1 (`packages/app-store/applecalendar/lib/CalendarService.ts`, `packages/app-store/applecalendar/api/add.ts`, `packages/app-store/applecalendar/_metadata.ts`, `packages/app-store/caldavcalendar/api/add.ts`, `packages/app-store/caldavcalendar/DESCRIPTION.md`, `packages/app-store/ics-feedcalendar/api/add.ts`, `packages/app-store/ics-feedcalendar/lib/CalendarService.ts`, `packages/lib/CalendarService.ts`, `packages/lib/package.json`, `packages/i18n/locales/en/common.json`)
- Morgen, iCloud integration: https://www.morgen.so/icloud-integration
- Morgen, CalDAVs supported by v4: https://www.morgen.so/guides/caldavs-supported-by-v4
- Motion, All things calendars: https://www.usemotion.com/help/time-management/all-things-calendars
- Motion, All things iCloud: https://www.usemotion.com/help/time-management/all-things-calendars/reference-all-things-calendars/all-things-icloud
- Akiflow, iCloud Calendar: https://product.akiflow.com/en/help/articles/1050432-icloud-calendar
- Fantastical, iCloud authentication: https://flexibits.com/fantastical/icloudauthentication
- Calendly community, iCloud calendar sync no longer possible: https://community.calendly.com/how-do-i-40/icloud-calendar-sync-no-longer-possible-2487
- Reclaim, How to use Reclaim with your existing calendars: https://help.reclaim.ai/en/articles/5202336-how-to-use-reclaim-with-your-existing-calendars
- Everhour, Connecting with Google, Outlook and iCloud calendars: https://support.everhour.com/article/603-calendar-integrations
- Harvest, integrations: https://www.getharvest.com/integrations
- Toggl, Integrations overview: https://docs.toggl.com/integrations-overview
- Clockify, Calendar: https://clockify.me/help/track-time-and-expenses/calendar-view
- Timely, AI time tracking sources: https://www.timely.com/help/handbook/integrations/ai-time-tracking-sources/

Not confirmed:
- Calendly's help page on iCloud (https://calendly.com/help/icloud-overview) redirected our fetch to a sign-in page. Search results quote it as saying that new iCloud connections are no longer supported as of 20 August 2024 while existing ones continue. We found no reason given by Calendly.
- Harvest's help pages returned 403, so only its integrations page was read. Timely's older article with an Apple Calendar workaround is no longer served.
- How Motion and Akiflow store the password. Their pages do not say.

## 4. Libraries for Node and TypeScript

| Library | What it does | License | State on 2026-12-23 |
| --- | --- | --- | --- |
| tsdav | CalDAV and CardDAV client | MIT | 2.5.3 of 2026-12-22, no open issues, about 355,000 downloads a week |
| ical.js | iCalendar parser with recurrence expansion | MPL-2.0 | 2.2.1 of 2025-08-08, 106 open issues, no dependencies, about 2.5 million downloads a week |
| node-ical | iCalendar parser with recurrence expansion | Apache-2.0 | 0.27.7 of 2026-11-27, 9 open issues, about 627,000 downloads a week |
| rrule | Recurrence rules only | BSD-3-Clause | 2.8.1 of 2023-11-10, 232 open issues, about 5.7 million downloads a week |
| ical-expander | Range expansion on top of ical.js | MIT | 3.2.0 of 2025-10-02 |

- tsdav runs on Node 18 and later and takes a custom `fetch`, which fits how Huygen's readers are tested. Its documentation shows iCloud as the first example: `serverUrl: 'https://caldav.icloud.com'`, the Apple Account as username, an app-specific password and `authMethod: 'Basic'`. `fetchCalendarObjects` takes `timeRange` and `expand`; `expand` "Requires `timeRange`; requests without it reject" (tsdav docs through Context7, `/natelindev/tsdav`).
- Known problems of tsdav with iCloud: issue 238 of December 2024, "cannot find homeUrl", where a user's fix was to stop sending two `Accept` headers. The release notes of 2.5.1 and 2.5.2, both of November 2026, say addresses are now resolved against the home set host, "supporting sharded hosts such as iCloud". Stay on a current release; Cal.diy's pinned 2.0.3 predates this.
- ical.js: `ICAL.Event.iterator()` walks a series and `getOccurrenceDetails()` returns each instance with its changed version if there is one, including changes that apply to all later instances. Expansion "always starts from the event's start", so a daily event from years ago is walked from its first day. Time zones come from the `VTIMEZONE` in the data or from zones registered beforehand (ical.js docs through Context7, `/kewisch/ical.js`). Cal.diy caps the walk at 365 instances and adds a zone when the data has none.
- node-ical: `expandRecurringEvent()` expands one event for a range with `EXDATE`, changed instances and daylight saving time handled, and marks all-day events. It resolves zone names without needing a `VTIMEZONE` and stops after 10,000 periods (node-ical README). It depends on `rrule-temporal` and `temporal-polyfill`, both MIT. Its version is still below 1.0.
- rrule expands a rule but does not parse calendars, and its README warns: "Returned UTC dates are always meant to be interpreted as dates in your local timezone." Its last release is three years old. node-ical depended on it until release 0.23.0 of January 2026 and uses `rrule-temporal` since.
- License fit with AGPL-3.0, from the FSF license list: the Expat (MIT) and Modified BSD licenses are "compatible with the GNU GPL"; Apache 2.0 is "compatible with version 3 of the GNU GPL"; for MPL 2.0, "Section 3.3 provides indirect compatibility between this license and the GNU GPL version 2.0, the GNU LGPL version 2.1, the GNU AGPL version 3", as long as the MPL files stay available under the MPL. The AGPL's terms "effectively consist of the terms of GPLv3" plus section 13. ical.js carries the plain MPL header, without the "Incompatible With Secondary Licenses" notice. All five can be used.
- A pair that covers both routes: tsdav for the CalDAV requests, and one parser for CalDAV objects and feeds alike. node-ical does more of the range work itself; ical.js has no dependencies and the longer record.

Sources:
- npm registry, per package: https://registry.npmjs.org/tsdav, https://registry.npmjs.org/ical.js, https://registry.npmjs.org/node-ical, https://registry.npmjs.org/rrule, https://registry.npmjs.org/ical-expander
- tsdav: https://github.com/natelindev/tsdav (README; `docs/src/content/docs/intro.md`; `docs/src/content/docs/caldav/fetchCalendarObjects.md`; issue 238; release notes of 2.5.1 and 2.5.2 in issues 289 and 290)
- ical.js: https://github.com/kewisch/ical.js (`lib/ical/event.js`; wiki pages Parsing iCalendar and Common Use Cases; `LICENSE`)
- node-ical README: https://github.com/jens-maus/node-ical/blob/master/README.md
- rrule README: https://github.com/jkbrzt/rrule/blob/master/README.md
- ical-expander: https://github.com/mifi/ical-expander
- FSF license list: https://www.gnu.org/licenses/license-list.html

Not confirmed: none of the libraries was run against iCloud for this note. Download and issue counts are as served on 2026-12-23.

## 5. Security and privacy

| | OAuth refresh token (Google today) | App-specific password | Public calendar link |
| --- | --- | --- | --- |
| What it opens | The scopes the user approved: for Huygen, reading events of the user's own calendars | Mail, contacts and calendars of the Apple Account, as far as Apple documents, with write access | One calendar, read-only |
| Who else can use it | A refresh token is exchanged together with Huygen's client secret (RFC 6749 section 6) | Anyone who holds the email address and the password | Anyone who holds the link |
| How the user ends it | Remove the app at the provider, or disconnect in Huygen, which revokes the grant | Remove the password at account.apple.com; Huygen can only forget it | Turn Public Calendar off |
| When it ends by itself | When unused or revoked, per provider | At every change of the Apple Account password | Not documented |
| What a leak of Huygen's database gives | Refresh tokens that need the client secret, and access tokens until they expire | Working credentials for each connected Apple Account, unless encrypted with a key kept elsewhere | Read access to the linked calendars |

- An app-specific password is a second password for the account's data, not a grant to one app. Apple documents no scope and no read-only variant (section 1). Morgen and Cal.diy both store it encrypted (section 3). We found no encryption of stored secrets in Huygen's repository, so this route brings a key to manage, also for self-hosters.
- Huygen cannot revoke an app-specific password. The existing disconnect revokes the OAuth grant at the provider; here the user has to remove the password at Apple.
- A public link stores nothing of the account, but the calendar becomes readable by everyone who has the link, with titles, descriptions and, where present, the names and email addresses of attendees (observed, section 1). The link should be treated as a secret: not logged, not shown in full after saving. Other providers say the same of theirs: "Do not share the secret address with others" (Google Calendar help).
- Fetching an address that a user typed is a server-side request forgery risk: "a user can control a URL to an External resource and the application makes a request to this URL", where allow lists "cannot be used" and the application has to check that the resolved address is not in a private range, and should not follow redirects unchecked (OWASP, case 2). For Huygen that means `https` only, a check of the resolved address, a size limit and a timeout. A self-hoster may want to allow a calendar server on their own network, which is a setting.
- A feed has no time range, so every read downloads the whole calendar (section 1). By our estimate a busy calendar of five years is a few megabytes before compression. A size limit and a short-lived copy in memory keep that bounded without storing events.

Sources:
- Google Calendar help, Sync Google Calendar with other applications: https://support.google.com/calendar/answer/37648
- OWASP, Server-Side Request Forgery Prevention Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html
- RFC 6749 (OAuth 2.0), section 6: https://www.rfc-editor.org/rfc/rfc6749
- Sections 1 and 3 for the Apple, Morgen and Cal.diy facts.

Not confirmed: what an app-specific password cannot do, for example signing in at icloud.com or changing account settings. Apple's page says only what it is for.

## 6. Other calendars with the same work

A pasted link serves, with no extra code per provider:

- Google Calendar: the "Secret address in iCal format". "When you add your secret address to your preferred application, you give the application read-only access". The user can reset it, and an administrator of a work account may have switched it off (Google Calendar help).
- Outlook.com: "you can publish your calendar so anyone can view your calendar or subscribe to it", choosing how much detail is shown. "HTML and ICS calendars are read-only" (Microsoft, Share your calendar in Outlook.com). Everhour uses exactly this for Outlook.
- Proton Calendar: "Anyone with the shared calendar link can view the calendar", as a limited view with busy times only or a full view with titles, descriptions, participants and locations, with "up to five links per calendar". Changes can take "up to eight hours". It is Proton's only route: "Proton Calendar doesn't support CalDAV" (Proton support). Its roadmap announces CalDAV "soon", through Proton Bridge, "our app that connects Proton to other email programs".
- Nextcloud: "Calendars can be published through a public link to make them viewable (read-only) to external users", and the public page gives the subscription link (Nextcloud user manual).
- Fastmail: "You can share calendars in your Fastmail account to anyone on the web via a public calendar URL", either with full event details or with busy times only. "URLs are not guessable", and a Reset URL button replaces one (Fastmail help).

CalDAV with a password serves, with the server address as the only difference:

- Fastmail: `https://caldav.fastmail.com/` with an app password. Fastmail lets the user "Choose what data your app has access to", which Apple does not (Fastmail help).
- Nextcloud: its own address per installation, `/remote.php/dav` in tsdav's example, with "a dedicated app password" when the account uses two-factor authentication (Nextcloud user manual; tsdav README).
- Not Google: "The CalDAV server refuses to authenticate a request unless it arrives over HTTPS with OAuth 2.0 authentication of a Google Account" (Google, CalDAV API guide). Huygen reads Google through its own API already.
- Morgen's experience is a warning against promising more than two: only iCloud and Fastmail are "fully supported" there, the rest "on a best-effort basis".

So the link route is generic by nature, and a CalDAV route built for iCloud is one address field away from generic CalDAV.

Sources:
- Google Calendar help: https://support.google.com/calendar/answer/37648
- Google, CalDAV API developer's guide: https://developers.google.com/workspace/calendar/caldav/v2/guide
- Microsoft, Share your calendar in Outlook.com: https://support.microsoft.com/en-us/outlook/share-your-calendar-in-outlook-com
- Proton, How to share a calendar with anyone via a link: https://proton.me/support/share-calendar-via-link
- Proton, Subscribe to an external calendar: https://proton.me/support/subscribe-to-external-calendar
- Proton for Business roadmap: https://proton.me/business/blog/proton-business-roadmap-2027
- Nextcloud user manual, Calendar: https://docs.nextcloud.com/server/latest/user_manual/en/groupware/calendar.html
- Nextcloud user manual, Manage connected browsers and devices: https://docs.nextcloud.com/server/latest/user_manual/en/session_management.html
- Nextcloud user manual, Synchronizing with Thunderbird: https://docs.nextcloud.com/server/latest/user_manual/en/groupware/sync_thunderbird.html
- Fastmail, Server names and ports: https://www.fastmail.help/hc/en-us/articles/1500000278342-Server-names-and-ports
- Fastmail, App passwords: https://www.fastmail.help/hc/en-us/articles/360058752854-App-passwords
- Fastmail, Calendar sharing via public URL: https://www.fastmail.help/hc/en-us/articles/360060590793-Calendar-sharing-via-public-URL

Not confirmed: what each provider's feed contains (attendee status, free or busy, cancelled events) and how fresh it is. Only iCloud feeds were fetched. Microsoft says of its feed only that "How often your ICS calendar syncs depends on the recipient's email provider."

## Measured on a test calendar, 2026-12-23

After this note was written, its open points on public feeds were measured with the product owner's Apple Account: a new calendar on icloud.com with four test events, made public, read without credentials, and deleted afterwards.

- The link has the shape `webcal://pNNN-caldav.icloud.com/published/2/<token>` and is 151 characters long. Fetched as `https://` it answers 200 with `Content-Type: text/calendar; charset=UTF-8`.
- The feed is live. An event created at 14:14:56 UTC was in the feed at 14:15:02, on the first request. An occurrence changed and one removed were in the feed within 10 seconds as well.
- The feed names the calendar: `X-WR-CALNAME:Huygen test`.
- An all-day event has `DTSTART;VALUE=DATE` and a `DTEND` on the next day.
- A daily series is one `VEVENT` with `RRULE:FREQ=DAILY;INTERVAL=1`. An occurrence changed alone is a second `VEVENT` with the same `UID` and a `RECURRENCE-ID` holding the original start. An occurrence removed alone is an `EXDATE` on the series. So the `UID` names the series, and an event id needs the `UID` together with the start of the occurrence.
- No event had `TRANSP`, `STATUS` or `LAST-MODIFIED`. The event form on icloud.com has no field to show an event as free: its fields are title, location, calendar, all day, start, end, repeat, alert, invitees, attachments, URL and notes.
- A request with `If-None-Match` and the feed's `ETag` got 200 and the full body. With gzip the feed of 4.5 KB took 1 KB.
- After Public Calendar was turned off, the link answered 404 with an empty body on the first request, within 10 seconds, and kept doing so. A link with a changed token answers 404 too, so a 404 does not tell a link that ended from one that was typed wrong.
- Turning Public Calendar on again showed the same link. The link belongs to the calendar, and icloud.com has no control to replace it. A user who wants a new link makes a new calendar.
- After the calendar was deleted the link answered 404.

Not measured: how an invitation the user declined appears, which needs a second account.

## Options for Huygen

| | What the user does | What Huygen stores | What it reads | What it misses | Effort (our estimate) |
| --- | --- | --- | --- | --- | --- |
| A. CalDAV with an app-specific password | Opens account.apple.com, creates a password, pastes it with their Apple Account email. Repeats this after every change of their Apple password | Email address and password, reversibly, so encrypted with a new server key; the home set address | Every calendar of the account, also shared ones, filtered by time on Apple's side, with attendees and free or busy | Subscribed feeds and calendars of other accounts shown in the Calendar app. Accounts without two-factor authentication | Medium: credential form, encrypted storage, discovery, calendar choice, reconnect state, parser and expansion |
| B. Pasted ICS link | Turns on Public Calendar for a calendar, copies the link, pastes it. Once per calendar | The link, as a secret | That calendar in full on every read: titles, times, recurrence, and attendees where present | Calendars the user did not publish. Free and cancelled flags were absent in the feeds we saw. No way to tell which attendee is the user without asking | Small: one field, a safe fetcher, parser and expansion |
| C. Both | Chooses | Both | Both | | B first; A then adds the CalDAV requests and the credential storage and reuses the parser |
| D. Apple's OAuth route | Clicks Allow, as with Google | Tokens, as with Google | Unknown | Unknown | Cannot be built until Apple grants access and documents it |
| E. Nothing | Keeps work meetings in a Google or Outlook calendar | Nothing | | iCloud | None; this is what Harvest, Toggl Track, Clockify and Timely do |

- A is how the calendar products do it, and it reads best. Its cost is not the code but the secret: a password for the user's mail and contacts on Huygen's server, with no scope, that Huygen cannot revoke, and that breaks when the user changes their Apple password. Calendly's withdrawal for new users shows that a large product found the route not worth keeping, whatever its reason was.
- B asks the user to make a calendar public, which Apple's own word for it makes plain. The link is long and unguessable in practice, and the user can end it with one switch. The data that can leak is that one calendar, read-only.
- B is also the only option that works beyond Apple with no added code, and the one precedent among time trackers.
- D is the right shape for Huygen, the same as Google and Microsoft, and worth asking for. It cannot be planned on.

## Recommendation

Build B first: a "calendar link" source that takes a pasted ICS or `webcal` link, with instructions for iCloud first and for Google, Outlook and Proton beside it.

Reasons:

1. It is the smallest version that is useful. One field, one safe fetch, one parser with expansion, mapped to the existing `CalendarEvent`. The suggestion flow, the decisions and the remembered project choices stay as they are, with the `UID` as event and series id.
2. It stores no secret of the Apple Account. The alternative puts a password for mail, contacts and calendars on the server and adds encryption and key handling that Huygen does not have yet.
3. It serves other calendars with the same code, including Proton, which has no other route.
4. Nothing in it is lost if A follows: the parser, the expansion and the mapping are what A needs too.

What the first version should hold to, from the sources:

- Say plainly on the screen that anyone with the link can read the calendar, and how to switch it off again.
- Expand recurrence in Huygen for the 8 days, with changed and removed instances, using the time zone of each event.
- Accept `webcal://` as `https://`. Fetch over `https` only, check the resolved address, limit size and time, and never log the link.
- Treat a feed that cannot be fetched like a calendar that is unavailable. When a link counts as ended depends on what iCloud answers for a calendar that is no longer public, which we could not test.
- Allow more than one link per user, since iCloud publishes per calendar.

The gaps this note could not close at first were measured afterwards, see "Measured on a test calendar": an edit shows within seconds, free and cancelled events are not marked, and a link answers 404 after Public Calendar is turned off. Only the declined invitation is still open.

Next to it, with no build: sign in to the Apple Developer account and submit the request for the OAuth route. If Apple grants it, Apple Calendar becomes a third provider in the existing OAuth shape, and A is never needed.

Build A only when users ask for it, and then as generic CalDAV with iCloud as a preset, behind encrypted storage of the password.

## Open decisions for the product owner

1. Public link or password: is asking a user to publish their calendar to anyone with the link acceptable for Huygen's privacy position, or does that weigh heavier than holding an app-specific password? This note recommends the link; the choice is about what Huygen tells its users to do.
2. Name and scope: is the feature "Apple Calendar", with a link field behind it, or a provider-neutral "calendar link" that lists Apple as one of several? The second matches what it is and avoids promising a connection that reads the whole account.
3. Declined and free events: a feed may not say which attendee the user is, and may not mark free time. Accept that such events are suggested and the user ignores them, or ask for the user's calendar email address to match attendees?
4. Number of links: one per user for parity with Google's primary calendar, or several?
5. Self-hosted installs: may an administrator allow links to private network addresses, for a calendar server on their own network?
6. Apple's OAuth route: does Huygen apply now? It needs the Apple Developer account, and we could not confirm whether a paid membership or a native app is required.
