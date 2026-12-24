# Self hosting

How to run Huygen on a server of your own with the compose file in the repository. The compose file starts two containers: Huygen and a Postgres 18 that holds all of its data.

## Requirements

- A Linux server with Docker and the Docker Compose plugin (`docker compose version` prints a version).
- About 1 GB of memory free for the two containers, and disk space for the database.
- A domain name that points at the server, if you want https (see [Behind a proxy](#behind-a-proxy-and-https)).
- Optional: an SMTP server for invoice emails and password reset, required for `SIGN_UP=open`, and a Recommand account for Peppol.

## Install

Fetch `compose.yaml` and `.env.example` from the repository into an empty folder on the server, and make `.env` from the example:

```sh
curl -fsSLO https://raw.githubusercontent.com/gjrkdk/huygen/main/compose.yaml
curl -fsSL https://raw.githubusercontent.com/gjrkdk/huygen/main/.env.example -o .env
```

Edit `.env` before the first start:

1. Set `BETTER_AUTH_SECRET` (next section).
2. Set `POSTGRES_PASSWORD` to a password of your own. Do it now: Postgres takes the password when it creates the database on the first start, and changing the variable later does not change the password of an existing database.
3. Set `BETTER_AUTH_URL` to the public address of the server, such as `https://huygen.example.com`.

Then start it:

```sh
docker compose up -d
docker compose ps
```

Huygen waits for Postgres, runs the migrations and serves on port 3000. A missing `BETTER_AUTH_SECRET`, an invalid `SIGN_UP` or `HOSTED`, `SIGN_UP=open` without email, only some of the Stripe variables or a failed migration stops Huygen with a message that says what to fix. Because `compose.yaml` sets `restart: unless-stopped`, the container then starts again and again with the same message, and `docker compose ps` shows it as restarting. Read the reason with `docker compose logs huygen`, fix `.env`, and run `docker compose up -d`. Open the address, sign up, and your workspace is created with the first account.

## Make a secret

`BETTER_AUTH_SECRET` signs the session cookies. Make one with:

```sh
openssl rand -base64 32
```

Put the output after `BETTER_AUTH_SECRET=` in `.env`. Keep it as it is afterwards: changing it signs everyone out.

## Behind a proxy and https

Compose publishes Huygen on port 3000 over plain http. On a public server, put a proxy with a certificate in front of it. Set `BETTER_AUTH_URL` to the https address people use; it is the address Huygen gives to MCP clients and in links. Without it Huygen takes the address from the `x-forwarded-host` and `x-forwarded-proto` headers of each request, so a proxy that sets them also works, except for password reset and `SIGN_UP=open`, which need `BETTER_AUTH_URL`.

An example Caddyfile; Caddy gets and renews the certificate itself:

```
huygen.example.com {
	reverse_proxy localhost:3000
}
```

Huygen allows 5 sign up attempts per hour from one address (a refused attempt counts too), and answers a sixth with 429 and a message to try again later. `SIGN_UP_ATTEMPTS_PER_HOUR` changes the number. Huygen reads the address from the last value of the `x-forwarded-for` header. Without a proxy, the server sets `x-forwarded-for` to the address of the connection when a request has none, so Huygen limits by that address. A client that sends an `x-forwarded-for` of its own picks the address it is counted under, so on a public server keep port 3000 closed and let a proxy in front set the header. Behind a proxy, make sure the proxy replaces any `x-forwarded-for` the client sends with the address of the client; Caddy does. The counts live in the memory of the server and restart with it.

Run Caddy on the same server, and open ports 80 and 443 but not 3000 to the outside. To keep 3000 closed, change the `ports` line of the `huygen` service in `compose.yaml` to `"127.0.0.1:3000:3000"`.

## Email

Set these in `.env` to let Huygen email invoices, invitations, links to reset a forgotten password and, under `SIGN_UP=open`, links to confirm an email address:

```sh
EMAIL_TRANSPORT=smtp
EMAIL_FROM=invoices@example.com
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=huygen
SMTP_PASSWORD=
```

`EMAIL_FROM` is the address every email comes from: invoices and invitations with the workspace's name as sender name, password reset and confirmation links with "Huygen". Port 465 connects over TLS; other ports upgrade with STARTTLS when the server offers it. For a server without sign in, leave `SMTP_USER` and `SMTP_PASSWORD` out. Password reset needs email and `BETTER_AUTH_URL`, because the link in the email points at that address and never at one a request names: without either, the sign in page has no "Forgot your password?" link and nobody can reset a forgotten password. Without `EMAIL_TRANSPORT` the email section of invoices is hidden too. To cap how many invoice emails one workspace sends per day, set `EMAIL_DAILY_LIMIT` to a whole number; the day is the calendar day in UTC, and once it is reached sending works again tomorrow. Left out, there is no cap, and sending over Peppol is never limited. Apply a change with `docker compose up -d`.

## Peppol

Huygen sends e-invoices over Peppol through [Recommand](https://recommand.eu), with an account of your own. Create an API key and secret in the Recommand dashboard and set:

```sh
PEPPOL_TRANSPORT=recommand
RECOMMAND_API_KEY=
RECOMMAND_API_SECRET=
```

Without `PEPPOL_TRANSPORT` the Peppol actions are hidden and finalising invoices still works. To have Huygen follow the status of sent documents as it changes, add a webhook in the Recommand dashboard for all companies, pointing at `https://huygen.example.com/webhooks/recommand`, with a secret of your choice, and set the same secret as `RECOMMAND_WEBHOOK_SECRET`. Without a webhook Huygen reads the status from Recommand when it is shown. `RECOMMAND_URL` is only for another address of Recommand.

## Plans and billing

A self hosted Huygen has no plans and no limits: every workspace can have as many members and clients as it likes and send through Peppol, and there is no plan page. Billing is off unless all four of these are set:

```sh
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
STRIPE_PRICE_MONTHLY=
STRIPE_PRICE_YEARLY=
```

They are there for the hosted version, which sells a paid plan through Stripe; leave them out. Setting some of them but not all stops Huygen at start with a message that names the missing ones. Without them the webhook at `/webhooks/stripe` answers 404.

## Who can sign up

`SIGN_UP` decides who can make an account by themselves:

- `first`, the default: only the first account on the server signs up by itself. Colleagues come in through an invitation from the owner or an admin.
- `open`: anyone who can reach the server can sign up. Use it for a public server. A new account gets an email with a link that works for 24 hours, and signs in only after following it; the sign in page can send the link again. Someone who signs up through an invitation does not confirm again, because the invitation already went to their address. Accounts that existed before this version count as confirmed.

`open` needs email to send those links: set `EMAIL_TRANSPORT=smtp` with `SMTP_HOST` and `EMAIL_FROM`, as in [Email](#email), and `BETTER_AUTH_URL` to the public address of the server. Without them Huygen stops at start with a message that says so.

Any other value stops Huygen at start with a message that names the two.

## Google and Microsoft

Signing in with Google or Microsoft and the suggested hours from their calendars need an app of your own at each provider. Set up the ones you want; without its keys a provider shows no buttons at all. Each provider needs two variables, four in all, with `BETTER_AUTH_URL` set to the public address of the server:

```sh
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
MICROSOFT_CLIENT_ID=
MICROSOFT_CLIENT_SECRET=
```

The redirect addresses, with your own address in place of `https://huygen.example.com`:

| Provider  | Redirect address                                                  | For                 |
| --------- | ----------------------------------------------------------------- | ------------------- |
| Google    | `https://huygen.example.com/api/auth/callback/google`             | Signing in          |
| Google    | `https://huygen.example.com/api/auth/callback/google-calendar`    | The calendar        |
| Microsoft | `https://huygen.example.com/api/auth/callback/microsoft`          | Signing in          |
| Microsoft | `https://huygen.example.com/api/auth/callback/microsoft-calendar` | The calendar        |

### A Google Cloud project

1. In the [Google Cloud console](https://console.cloud.google.com), create a project for Huygen.
2. Under APIs & Services, Library, enable the Google Calendar API.
3. Under Google Auth Platform, Branding, fill in the app name, a support email address and the address of your server. Under Audience, choose the user type:
   - Internal, when everyone who uses your Huygen has an account in your Google Workspace organisation. Only accounts of the organisation can sign in, and Google asks for no verification, also not for the calendar.
   - External, for any Google account. Signing in with the profile and the email address needs no verification. The calendar scope is sensitive: until Google has verified the app, people see Google's screen for an unverified app and at most 100 accounts can connect. While the app is in testing, add those accounts as test users; for more, publish the app and request verification under Verification Center.
4. Under Data Access, add the scopes `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` and `.../auth/calendar.events.owned.readonly`.
5. Under Clients, create an OAuth client of the type "Web application" with the two Google redirect addresses as authorised redirect URIs. Its client ID is `GOOGLE_CLIENT_ID` and its client secret `GOOGLE_CLIENT_SECRET`.

### A Microsoft Entra app

1. In the [Azure portal](https://portal.azure.com), under Microsoft Entra ID, App registrations, register a new app with the supported account types "accounts in any organizational directory and personal Microsoft accounts".
2. Under Authentication, add the platform "Web" with the two Microsoft redirect addresses.
3. Under API permissions, add the delegated Microsoft Graph permissions `openid`, `email`, `profile`, `offline_access` and `Calendars.Read`. None of them needs an admin, but some organisations let only an admin consent to an app, or only to an app of a verified publisher; an admin of such an organisation grants the permissions once for the organisation.
4. Under Certificates & secrets, create a client secret. The app's Application (client) ID is `MICROSOFT_CLIENT_ID` and the secret's value `MICROSOFT_CLIENT_SECRET`. A client secret expires; make a new one before it does.

Apply the keys with `docker compose up -d`. The sections below say what each provider does once its keys are set.

### Disconnecting and deleting

People disconnect a calendar from their profile. Huygen then revokes its access at Google and deletes the stored tokens; Google ends the access of the OAuth client as a whole, so a later Google sign in asks for consent again. When Google cannot be reached, the calendar stays connected and the profile asks to try again. Microsoft gives apps no way to withdraw a user's consent, so for Microsoft Huygen deletes its tokens and the profile tells people where to remove Huygen from their Microsoft account. Which events were approved or ignored is kept, so they are not suggested again after connecting once more. Deleting an account deletes all tokens and decisions of the account and then revokes every grant at Google, for signing in and for the calendar. A revocation that fails, because Google cannot be reached, does not stop the deletion: Huygen logs it, and since the tokens are gone it cannot use the grant anymore.

## Sign in with Google

People can sign up and sign in with their Google account when both of these are set, with `BETTER_AUTH_URL` set to the public address of the server:

```sh
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

They are the keys of an OAuth client of the type "Web application" in a Google Cloud project of your own, with `https://huygen.example.com/api/auth/callback/google` as its authorised redirect URI. Signing in asks Google only for the profile and the email address. Without the keys no Google button shows; setting one of the two, or both without `BETTER_AUTH_URL`, stops Huygen at start with a message that says what is missing.

Signing up with Google follows the same rules as [Who can sign up](#who-can-sign-up): the address counts as confirmed, the sign up limit applies, and under `first` only the first account or an invitation signs up this way. An invitation is accepted only with a Google account of the invited address. A Google sign in for the address of an existing, confirmed account links Google to that account. On the profile, people see how they sign in, link Google, and unlink it as long as another way to sign in remains; someone without a password sets one through the password reset.

## Sign in with Microsoft

People can sign up and sign in with a Microsoft work or school account (Microsoft 365) or a personal account (outlook.com) when both of these are set, with `BETTER_AUTH_URL` set to the public address of the server:

```sh
MICROSOFT_CLIENT_ID=
MICROSOFT_CLIENT_SECRET=
```

Register an app in Microsoft Entra ID (App registrations in the Azure portal) of your own:

- Supported account types: accounts in any organizational directory and personal Microsoft accounts.
- Redirect URI: the platform "Web" with `https://huygen.example.com/api/auth/callback/microsoft`.
- `MICROSOFT_CLIENT_ID` is the app's Application (client) ID; `MICROSOFT_CLIENT_SECRET` is the value of a client secret under Certificates & secrets. A client secret expires; make a new one before it does.

Signing in asks Microsoft only for the profile and the email address. Without the keys no Microsoft button shows; setting one of the two, or both without `BETTER_AUTH_URL`, stops Huygen at start with a message that says what is missing.

Signing up with Microsoft follows the same rules as signing up with Google. One thing differs: a Microsoft sign in never links to an existing account by its email address, because some Microsoft tenants let an admin give a user any address ("nOAuth"). Someone whose address already has an account is told to sign in to it first and link Microsoft from the profile; there they link and unlink Microsoft as long as another way to sign in remains.

## Sign in with GitHub

People can sign up and sign in with their GitHub account when both of these are set, with `BETTER_AUTH_URL` set to the public address of the server:

```sh
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
```

They are the keys of a GitHub App of your own. Register it under Settings, Developer settings, GitHub Apps, New GitHub App, on your personal account or on an organization:

1. Fill in "GitHub App name", and the address of your server under "Homepage URL".
2. Under "Callback URL", enter `https://huygen.example.com/api/auth/callback/github`, with your own address. Leave "Request user authorization (OAuth) during installation" off.
3. Keep "Expire user authorization tokens" selected, so the tokens GitHub gives for signing in expire and are refreshed.
4. Under "Webhook", clear "Active": Huygen uses no webhook.
5. Under "Permissions", Account permissions, set "Email addresses" to "Read-only". Signing in needs no other permission; suggested hours do, see [Connect GitHub for suggested hours](#connect-github-for-suggested-hours).
6. Under "Where can this GitHub App be installed?", choose "Any account". People sign in by authorizing the app; they do not have to install it.
7. Select "Create GitHub App". Its "Client ID" is `GITHUB_CLIENT_ID`. Under "Client secrets", generate a new client secret; its value is `GITHUB_CLIENT_SECRET`.

Signing in reads only the profile and the email addresses of the GitHub account, never its repositories or activity. Without the keys no GitHub button shows on the sign in, sign up and profile pages; setting one of the two, or both without `BETTER_AUTH_URL`, stops Huygen at start with a message that says what is missing.

Signing up with GitHub follows the same rules as signing up with Google, with the address GitHub reports as verified as the confirmed address. A GitHub account without a verified address cannot sign up; people verify one at GitHub first. An invitation is accepted only when that verified address is the invited address. Like Microsoft, a GitHub sign in never links to an existing account by its email address: someone whose address already has an account is told to sign in to it first and link GitHub from the profile. A GitHub account is linked to one Huygen account at a time, and GitHub is unlinked on the profile as long as another way to sign in remains.

## Linking from the profile

A signed in user links Google, Microsoft or GitHub from the profile, also when the provider's email address differs from the address of the Huygen account: being signed in to both proves the person controls both. The Huygen account keeps its own address. A calendar connects only for the account of the person's own address.

## Suggested hours from the Google calendar

The same keys let people connect their Google calendar from their profile. Add `https://huygen.example.com/api/auth/callback/google-calendar` as a second authorised redirect URI of the OAuth client, and enable the Google Calendar API in the Google Cloud project. Connecting asks, in a consent of its own, for `calendar.events.owned.readonly` with offline access; it does not make Google a way to sign in, and only the Google account of the person's own email address connects. On the time page, Huygen then fetches the events of that day and the 7 days before it from the primary calendar and shows them as suggestions to approve or ignore. It stores which events were approved or ignored, never the events themselves, and per person and workspace which recurring series and which titles went to which project and task, so the next event of that series or with that title is suggested there again. Titles are stored only as a hash. When Google no longer accepts the access, the profile shows the calendar as disconnected with a button to connect it again.

For development and tests, `GOOGLE_CALENDAR=fake` gives every user a connected calendar with a standup at 09:00, a weekly meeting at 11:00 and a workshop at 14:00 on the day asked, and the same weekly meeting the day before, without Google.

## Suggested hours from calendar links

People can add calendar links on their profile: the address of one calendar at iCloud, Proton Calendar, Fastmail, Nextcloud or another service. [Connect a calendar](connect-a-calendar.md) tells them how to get one. Calendar links need no setup: no keys, no app at a provider and no variable in `.env`.

Your server reads the calendar itself, so it makes requests over https to the host in the link, and to a host that one redirects to. When outgoing traffic is restricted, allow the hosts your users need. Huygen reads a link once when it is added and then when its user asks for suggestions, or approves or ignores one while what was read is older than 5 minutes: at most once every 5 minutes while the reads succeed, for at most 10 seconds and 5 MB.

Addresses on a private network are refused, so that nobody can use a link to reach what is behind your firewall. Huygen checks every address the host resolves to, also after a redirect, and there is no setting to allow one. A calendar server that only your own network can reach, such as a Nextcloud at the office, therefore does not work as a calendar link.

For development and tests, `CALENDAR_LINKS=fake` gives the same calendar for every link, named "Work", with a call from 16:00 to 17:00 in Amsterdam every day, without asking the address. A link with `stops-working` in its address gives that calendar once, when it is added, and has stopped working after that.

## Connect GitHub for suggested hours

People connect GitHub from their profile, so Huygen can suggest hours from what they did there themselves. It goes through the same GitHub App as signing in, as a separate step with tokens of its own: signing in with GitHub connects nothing, and connecting does not make GitHub a way to sign in. Add this to the app from [Sign in with GitHub](#sign-in-with-github):

1. Select "Add callback URL" and enter `https://huygen.example.com/api/auth/callback/github-activity` as a second "Callback URL", with your own address, and keep the first.
2. Under "Permissions", Repository permissions, set "Contents", "Pull requests" and "Issues" to "Read-only". "Metadata" is then on "Read-only" as well. Leave everything else on "No access", also "Events" under Organization permissions: see [Suggested hours from activity](#suggested-hours-from-activity).
3. Keep "Expire user authorization tokens" selected, and "Active" under "Webhook" cleared: Huygen refreshes the tokens when it uses them and uses no webhook.
4. Set `GITHUB_APP_SLUG` in `.env` to the last part of the app's address, `https://github.com/apps/<slug>`:

```sh
GITHUB_APP_SLUG=
```

Without `GITHUB_APP_SLUG`, or without the two GitHub keys, no button to connect GitHub shows. The slug without the keys stops Huygen at start with a message that says what is missing.

Huygen reads private repositories only where the app is installed and the person has access themselves. The profile lists the accounts and organizations where it is installed for them, and links to installing it on another one. In an organization the person does not own, an owner has to install it. When you add permissions to an app that is installed already, GitHub asks the owner of each installation to accept them.

The GitHub account may have another email address than the Huygen account. A GitHub account is connected to one Huygen account at a time, and connecting another GitHub account replaces the one before. When GitHub no longer accepts the access, the profile shows GitHub as disconnected with a button to connect it again. Disconnecting revokes Huygen's token at GitHub and deletes it, and keeps what the person decided about suggestions. When GitHub cannot be reached at that moment, Huygen logs it and disconnects anyway. Deleting the account does the same with the tokens for signing in and for suggestions.

## Connect Linear for suggested hours

People connect Linear from their profile, so Huygen can suggest hours from what they did there themselves. It needs an OAuth application of your own in Linear, and both of these set, with `BETTER_AUTH_URL` set to the public address of the server:

```sh
LINEAR_CLIENT_ID=
LINEAR_CLIENT_SECRET=
```

An admin of a Linear workspace registers the application at `https://linear.app/settings/api/applications/new`. Linear advises a workspace of its own for it, because every admin of that workspace can change the application:

1. Fill in "Application name", such as Huygen, and your own name or company under "Developer name". Under "Developer URL", enter the address of your server. Linear refuses `http://localhost:3000` there with "Must be a valid URL"; for a local setup any public address works, such as that of the repository, `https://github.com/gjrkdk/huygen`.
2. Under "Redirect URIs", enter `https://huygen.example.com/api/auth/callback/linear-activity`, with your own address.
3. Turn "Public" on when people from other Linear workspaces have to connect too; otherwise leave it off.
4. Leave "Client credentials" and "Webhooks" off: Huygen uses neither.
5. Select "Create". The "Client ID" is `LINEAR_CLIENT_ID` and the "Client Secret" is `LINEAR_CLIENT_SECRET`.

Without the keys no button to connect Linear shows; setting one of the two, or both without `BETTER_AUTH_URL`, stops Huygen at start with a message that says what is missing. Huygen asks for the scope `read` only, so it changes nothing in Linear. There is no sign in with Linear. Linear records no change of status when the status is set within moments of creating the issue, so then only the creation shows.

The Linear account may have another email address than the Huygen account. A connection covers one Linear workspace: the one the person picks when allowing Huygen. A Linear account is connected to one Huygen account at a time, where Linear counts the same person in two workspaces as two accounts, and connecting another account or workspace replaces the one before. In a workspace that approves third-party applications, an admin has to approve Huygen first. Linear's tokens last 24 hours and Huygen refreshes them when it uses them; someone who does not use Huygen for 30 days has to connect again. When Linear no longer accepts the access, the profile shows Linear as disconnected with a button to connect it again. Disconnecting revokes Huygen's access at Linear and deletes the tokens, and keeps what the person decided about suggestions. When Linear cannot be reached at that moment, Huygen logs it and disconnects anyway. Deleting the account does the same.

## Suggested hours from activity

Huygen groups what people did themselves at GitHub into suggested hours on the time page: commits they wrote, pull requests they opened, merged or closed, reviews and comments they wrote, and issues they opened or closed. It asks GitHub for them when someone opens the time page or asks for suggestions, for that day and the 7 days before it, with the token of that person's own connection. That takes about seven to ten requests, and up to about forty for someone very busy, many of them at the same time, out of the limits GitHub gives each person. A commit that merges another branch, with more than one parent, is left out. For someone very busy, Huygen reads the most recently changed: at most 50 pull requests they opened, 50 they commented on, 50 they reviewed, 100 they were otherwise involved in, 100 issues, and 500 commits they wrote. From their events it looks up at most 50 pull requests and issues and 25 pushes that it did not find otherwise.

Commits outside a pull request can be missing. Huygen finds them only through the person's events at GitHub, which [hold at most 300 events of the last 30 days and can lag from 30 seconds to 6 hours](https://docs.github.com/en/rest/activity/events). For someone very busy 300 events can be less than the 8 days Huygen reads: for one account with coding agents they covered two and a half days. The first push of a new branch can be missing from them altogether. A commit shows after all once its branch has a pull request.

As far as GitHub documents, no permission of the GitHub App changes that. GitHub's page about [events](https://docs.github.com/en/rest/activity/events) names an "Events" user permission for seeing private events, but the [permissions a GitHub App can have](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps) list "Events" only under Organization permissions, and only for the events of an organization, which Huygen does not read. So leave it on "No access". GitHub does not document whether the events of a person include private repositories where the app is not installed; Huygen cannot read the commits there in any case.

Commits made with a coding agent, which name it as co-author, are not counted as the person's own work: they give no suggestion and change none, and only show, marked, under a suggestion with times from the same repository when they fall inside its time. Without such a co-author Huygen cannot tell, and counts the commit as the person's own. The same goes for issues, comments and pull requests that an agent makes in the person's name, unless the agent reports its sessions: what happens at GitHub in a repository while such a session works there belongs to the session, and shows under it on the time page. See [Report agent sessions](connect-an-agent.md#report-agent-sessions).

From Linear it takes the issues they created, the comments they wrote on issues and the changes of status they made, at the time Linear recorded them. What an integration or someone else did is left out. An issue belongs to its Linear project when it has one, and then to its team. This takes two to five requests, for the same days and with the token of the person's own connection. Huygen reads at most 250 comments and 250 created issues, and the latest 50 changes of each of the 200 most recently changed issues that the person is assigned to, created, subscribed to or was active in. GitHub and Linear work that goes to the same project comes together in one suggestion.

When GitHub or Linear cannot be reached, the time page says which one and still shows the hours, the calendar suggestions and those from the other. Until then Huygen does not ask about empty stretches between work.

Prompts that a person types to a coding agent count as well, on each machine where they say they type the prompts themselves: see [Report agent sessions](connect-an-agent.md#report-agent-sessions). They need no key or connection, so they give suggestions on a server without GitHub and Linear too. Huygen stores them with what else the machine reports, until the person deletes their account.

For development and tests, `ACTIVITY_SOURCE=fake` gives every user three stretches of work, a single moment and two commits made with a coding agent on the day asked, and one stretch the day before, and shows GitHub and Linear as connected on the profile. Leave it out on a real server. Huygen stores which moments a person approved or ignored, only as a hash, and the start and end of each empty stretch they ignored, never the activity itself: it stores no activity from GitHub or Linear in the database or on disk. What it fetched for a person stays in the memory of the server for at most 5 minutes, for that person only, so that approving, ignoring and loading the list again do not ask GitHub or Linear again; new activity can therefore take 5 minutes to show. It is dropped as soon as the person connects or disconnects GitHub or Linear or deletes their account. Per workspace it also stores which project a repository, folder, Linear project or Linear team goes to, or that it is never suggested, with its name.

## Suggested hours from the Microsoft calendar

The Microsoft keys let people connect their Microsoft 365 or outlook.com calendar from their profile, in the same way. In the app registration in Microsoft Entra ID, add `https://huygen.example.com/api/auth/callback/microsoft-calendar` as a second redirect URI of the platform "Web", and add the delegated Microsoft Graph permission `Calendars.Read` under API permissions. Connecting asks, in a consent of its own apart from signing in, for `Calendars.Read` and `offline_access`; it does not make Microsoft a way to sign in, and only the Microsoft account of the person's own email address connects. Huygen reads the events of the default calendar and treats them as it treats Google's: all day, declined and free events are not suggested. Someone with both calendars connected sees the suggestions of both. Some organizations let only an admin consent to an app; an admin of such a tenant grants `Calendars.Read` for the organization once in the Azure portal.

## Back up and restore

All data is in Postgres, in the `postgres` volume. Make a backup with `pg_dump` into a file on the server:

```sh
docker compose exec -T postgres pg_dump --username=huygen --dbname=huygen --format=custom > huygen.dump
```

Copy the file to another machine; a backup on the same disk is lost with it. Keep `.env` with it, or at least `BETTER_AUTH_SECRET`.

To restore it into the running setup, stop Huygen, restore over the database and start it again:

```sh
docker compose stop huygen
docker compose exec -T postgres pg_restore --username=huygen --dbname=huygen --clean --if-exists --no-owner < huygen.dump
docker compose start huygen
```

`--clean` replaces what is in the database with the contents of the dump.

To restore on a new server, install as above but start only Postgres, create the role Huygen's migrations make, restore, and then start everything. The role belongs to the Postgres server and is not in the dump:

```sh
docker compose up -d postgres
docker compose exec -T postgres psql --username=huygen --dbname=huygen --command="create role huygen_app nologin"
docker compose exec -T postgres pg_restore --username=huygen --dbname=huygen --clean --if-exists --no-owner < huygen.dump
docker compose up -d
```

Use the same `POSTGRES_PASSWORD` and `BETTER_AUTH_SECRET` as before, or sessions end.

## Update

Migrations only go forward: a newer Huygen changes the database, and an older one cannot read it. So make a backup first, and to go back to an older version, restore the backup.

```sh
docker compose exec -T postgres pg_dump --username=huygen --dbname=huygen --format=custom > huygen-before-update.dump
docker compose pull && docker compose up -d
```

Huygen runs the new migrations when it starts.

## Versions

`compose.yaml` runs `ghcr.io/gjrkdk/huygen:latest`. Change the tag of the `image` line of the `huygen` service to choose how you follow Huygen:

| Tag      | You get                                                          |
| -------- | ---------------------------------------------------------------- |
| `0.1.0`  | Exactly that release; it changes only when you change the tag    |
| `0.1`    | The newest patch release of 0.1                                  |
| `latest` | The newest release, whatever its number                          |
| `edge`   | The newest build of the main branch, to try what is coming next  |

Pin a version on a server you rely on and move to a new one on purpose, after a backup. Use `edge` on a server you can lose.
