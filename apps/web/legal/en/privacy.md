# Privacy statement

Version of 24 December 2026. This statement is written in English and in Dutch. If the two differ, the Dutch text prevails.

## Who we are

The hosted version of Huygen is provided by Bold Innovations BV, a private limited company under Dutch law ("we"). This statement explains which personal data we process when you use the hosted Huygen, why, and what you can do about it. Huygen is open source software; if you run it on your own server, this statement does not apply and you are responsible for your own data.

For the data your workspace stores about its own clients, contacts and colleagues, your organisation is the controller and we are its processor. That is described in the [data processing agreement](/legal/en/data-processing-agreement). This statement covers the data we process as controller ourselves: your account and the use of the service.

## What we store and why

- Your account: your name, your email address, a hash of your password and the moment you agreed to the terms and this statement. We need these to let you sign in and to show who did what in a workspace.
- Your sessions: a session cookie in your browser, and on our server the IP address and browser of each session. We need these to keep you signed in and to keep accounts safe.
- What you put in a workspace: clients, projects, tasks, rates, hours, invoices, settings, invitations and the apps you connect. We store these because the service is made to keep them for you.
- Emails we send: the email address and the content of invoice emails, invitations and the links to confirm an address or reset a password.
- The plan of a workspace: until when it has free access, and for a paid plan the identifiers that Stripe gives the customer and the subscription, its status, monthly or yearly, the number of members and the end of the current period. We need these to know which plan a workspace has. We never see or store card details.
- Security limits: to stop scripts that try to sign up or sign in many times, we count attempts per IP address in memory for at most an hour. These counts are not written to disk.

We do not sell your data, we do not show advertising and we do not use tracking or analytics cookies. The only cookie is the session cookie, which is needed for signing in.

## Legal basis

We process your account, sessions and workspace data because it is needed to provide the service you signed up for (article 6(1)(b) GDPR). We process the plan of a workspace because it is needed to provide the plan you chose (article 6(1)(b) GDPR). We process the data of a Google, Microsoft, GitHub or Linear account you sign in with or connect because you ask us to, to provide that part of the service (article 6(1)(b) GDPR). The same goes for the calendar links you add and for what the machines you add report about agent sessions. We process IP addresses and security limits because we have a legitimate interest in keeping the service and your account safe (article 6(1)(f) GDPR).

## Where your data is

Your data stays in the European Union, apart from the payment details that Stripe processes, as described under Payments. The app and its database run on a server of Hetzner Online GmbH in a data centre in the European Union. Email goes out through Amazon SES of Amazon Web Services EMEA SARL, and the nightly backups are stored, encrypted, in Amazon S3, both in a region of Amazon Web Services in the European Union.

If your workspace uses them, a few features send data to the service they connect to: a VAT number is checked with VIES of the European Commission, e-invoices sent through Peppol go through the access point Recommand, an import from Harvest reads your data at Harvest with the token you give, a calendar you connect is read at Google or Microsoft, as described under Google and Microsoft accounts, and a calendar link is read at the address you gave, as described under Calendar links.

## Payments

When the owner of a workspace pays for the paid plan, the payment goes through Stripe. The subscription is sold by Link, a company of Stripe, as merchant of record, so Stripe processes the payment data itself: the name, email address, billing address, tax number and card or other payment details the owner enters at checkout and in the customer portal. Stripe does so as controller under its own privacy policy, which it shows at checkout, and may process this data outside the European Union. From Stripe we only receive what is listed above under the plan of a workspace.

## Google and Microsoft accounts

You can sign up and sign in with a Google or Microsoft account, and connect your Google or Microsoft calendar to have Huygen suggest hours from it. Both are optional and separate: signing in does not give Huygen your calendar.

- Signing in: Huygen asks Google or Microsoft only for your name, your email address and the identifier of your account. It stores the identifier and the tokens the provider gives with your account, to sign you in.
- Your calendar: when you connect it from your profile, Huygen asks in a consent of its own for read access to your calendar, calendar.events.owned.readonly at Google and Calendars.Read at Microsoft. When you open the time page, or ask for suggestions through the API or an agent, Huygen reads the events of that day and the 7 days before it from your primary calendar: their title, start and end, whether they last all day, whether they repeat, and whether you declined them or marked them as free. It uses them only to show you suggested hours. Nobody else in your workspace sees them, not even its owners and admins.
- What is stored: Huygen does not store your events, their titles or their attendees. It stores the tokens that let it read your calendar, and the identifiers of the events you approved or ignored, so that they are not suggested again. An event you approve becomes an ordinary hour, with the event's title as its note and the event's start and end.
- Google user data: Huygen's use and transfer to any other app of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. We use Google user data only to sign you in and to suggest hours from your calendar. We do not use it for advertising, we do not sell it, we do not use it to train AI models, and we do not transfer it to others, except as needed to provide these features, to keep the service safe, or when the law requires it. Nobody at Bold Innovations BV reads it, unless you ask us to for support, it is needed for security, or the law requires it.
- Disconnecting: from your profile you disconnect your calendar at any time. Huygen then revokes its access at Google and deletes its tokens, and keeps which events you approved or ignored. Google ends Huygen's access as a whole, so a later sign in with Google asks for your consent again. Microsoft gives apps no way to withdraw your consent, so Huygen deletes its tokens and you remove Huygen from your Microsoft account yourself, at account.live.com/consent/Manage for a personal account or myapps.microsoft.com for a work account. You can also withdraw Huygen's access at Google yourself, at myaccount.google.com/permissions. When you delete your account, Huygen deletes all its tokens, which events you approved or ignored and the projects and tasks remembered for suggestions, and asks Google to revoke its access. If Google cannot be reached at that moment, the access ends anyway because Huygen no longer has the tokens, and you can remove Huygen at myaccount.google.com/permissions.

## Calendar links

On your profile you can add the link of a calendar, for example of a public iCloud calendar, to have Huygen suggest hours from it. It is optional. Anyone who has such a link can read that calendar, so we treat it as a secret.

- What is stored: Huygen stores the link, the name of the calendar, when you added it and, if it no longer gives the calendar, since when the link stopped working. After you add a link, Huygen shows only the name, the host and the last 4 characters. Nobody else in your workspace sees your links, not even its owners and admins.
- What is read: our server reads the calendar once when you add the link, and after that when you open the time page, or ask for suggestions through the API or an agent. Approving or ignoring a suggestion also reads the calendar again when what was read is older than 5 minutes. A link always gives the whole calendar, with everything your calendar service puts in it, such as descriptions and the people invited. Of that, Huygen uses only the events of that day and the 7 days before it: their title, start and end, whether they last all day, whether they repeat, and whether they are cancelled or marked as free. It uses them only to show you suggested hours. Nobody else in your workspace sees them. The service behind the link sees that our server asks for the calendar; Huygen does not send it your name or your email address.
- What is not stored: Huygen does not store the events of the calendar. What it read stays in the memory of our server for at most 5 minutes, only to answer you. It is not written to the database or to disk, and it is gone as soon as you remove the link or delete your account.
- What is kept about suggestions: the identifiers of the events you approved or ignored, so that they are not suggested again. Per workspace, Huygen also keeps which project and task you chose for a repeating event or for a title, so that it can propose them again: the event by its identifier, the title only as a hash. An event you approve becomes an ordinary hour, with the event's title as its note, unless you change it.
- Ending it: when you remove a link on your profile, Huygen deletes it and stops reading the calendar at once, and keeps what you decided about suggestions. Deleting your account deletes your links, which events you approved or ignored and the projects and tasks remembered for suggestions. The link itself keeps working for anyone who has it, until you turn off the sharing at your calendar service.

## Signing in with GitHub

You can sign up and sign in with a GitHub account. Huygen asks GitHub only for your name, the email addresses of your account and whether GitHub verified them, and the identifier of your account. It stores the identifier and the tokens GitHub gives with your account, to sign you in, and uses the address GitHub verified as the address of a new Huygen account. Signing in with GitHub does not read your activity at GitHub: Huygen does not read your repositories, commits or issues. Unlinking GitHub on your profile deletes the identifier and the tokens; you remove Huygen from your GitHub account yourself, at github.com/settings/apps/authorizations.

From your profile you can also connect GitHub for suggested hours. That is a separate step with tokens of its own. Huygen then stores the identifier of the GitHub account and those tokens, and asks GitHub on which accounts and organizations its app is installed for you, to show you that list on your profile. It does not store the list.

- What is read: when you open the time page, or ask for suggestions through the API, Huygen reads with those tokens what you did yourself at GitHub on that day and the 7 days before it: commits you wrote, pull requests you opened, merged or closed, reviews and comments you wrote, and issues you opened or closed. For each it uses the time, the repository, the title of the pull request or issue or the message of the commit, the link, and whether a coding agent is named as co-author. Commits made with a coding agent are not counted as your own work: Huygen suggests no hours from them, and only shows them under a suggestion from the same repository when they fall inside its time. When a machine of yours reports agent sessions, Huygen compares the time and the repository with those sessions: what happened in a repository while an agent worked there is not suggested as your own work, and shows under the session. To find these, Huygen looks through your recent events and through the pull requests and issues you were involved in; what others did there passes through and is left out. Commits outside a pull request can be missing, because GitHub gives only your latest 300 events, of at most 30 days. It does not read the text of comments and reviews or the contents of files. It uses this only to show you suggested hours. Nobody else in your workspace sees it, not even its owners and admins.
- What is not stored: Huygen does not store your activity, so no commits, titles, messages or links. What it read stays in the memory of our server for at most 5 minutes, only to answer you, so that approving or ignoring a suggestion does not have to ask GitHub again. It is not written to the database or to disk, and it is gone as soon as you disconnect GitHub or delete your account.
- What is kept: which moments you approved or ignored, only as a hash, so that they are not suggested again, and per workspace which project a repository goes to, or that it is never suggested, with the name of the repository. A suggestion you approve becomes an ordinary hour, with the titles of the first two pull requests or issues as its note, unless you change it.

Disconnecting GitHub deletes the identifier and the tokens and asks GitHub to revoke them, and keeps what you decided about suggestions. Deleting your account does the same, also for the tokens of signing in, and deletes what you decided.

## Connecting Linear

From your profile you can connect Linear for suggested hours. Linear asks you to allow Huygen read access, for one Linear workspace. Huygen then asks Linear for the identifier and name of your account there, and stores the identifier and the tokens Linear gives. You cannot sign in with Linear, and Huygen changes nothing in Linear.

- What is read: when you open the time page, or ask for suggestions through the API, Huygen reads with those tokens what you did yourself at Linear on that day and the 7 days before it: issues you created, comments you wrote and changes of status you made. For each it uses the time, the title and link of the issue, and the names of its project and team. To find these, Huygen looks through the history of issues you were involved in; what others did there passes through and is left out. It does not read the text of comments or the description of issues. It uses this only to show you suggested hours. Nobody else in your workspace sees it, not even its owners and admins.
- What is not stored: Huygen does not store your activity, so no issues, titles, comments or links. What it read stays in the memory of our server for at most 5 minutes, only to answer you, so that approving or ignoring a suggestion does not have to ask Linear again. It is not written to the database or to disk, and it is gone as soon as you disconnect Linear or delete your account.
- What is kept: which moments you approved or ignored, only as a hash, so that they are not suggested again, and per workspace which project a Linear project or team goes to, or that it is never suggested, with its name. A suggestion you approve becomes an ordinary hour, with the titles of the first two issues as its note, unless you change it.

Disconnecting Linear deletes the identifier and the tokens and asks Linear to revoke them, and keeps what you decided about suggestions. Deleting your account does the same, and deletes what you decided. If Linear cannot be reached at that moment, the access ends anyway because Huygen no longer has the tokens, and you can remove Huygen yourself in your Linear settings.

## Agent sessions

You can install a plugin in Claude Code that tells Huygen when a coding agent worked for you. It is optional: Huygen receives nothing until you add a machine on your profile and put its token in the plugin on that machine.

- What the plugin sends: the name of the agent, the identifier of the session, what happened (the session started, a prompt was sent, the agent stopped, is still at work, or the session ended), the time, the repository with its owner and, outside GitHub, its host, and the branch. In a folder without a remote repository it sends the name of the folder instead of a repository.
- What the plugin never sends: the text of your prompts, the answers of the agent, code, the names of files, the commands the agent ran, or the path of the folder.
- What is stored: these reports, and for each machine its name, whether you type the prompts there yourself, when you added it, when it last reported and when you revoked it. Of the token we store only a hash. We use this to show you how long agents worked and to suggest hours. Nobody else in your workspace sees your machines or your sessions, not even its owners and admins.
- What is kept about suggestions: which prompts you approved or ignored, only as a hash, so that they are not suggested again, and per workspace which project a repository or folder goes to, or that it is never suggested, with its name. A suggestion you approve becomes an ordinary hour. When it rests on prompts only, the names of the first two branches are its note, unless you change it.
- How long: sessions are kept until you delete them or your account. Revoking a machine deletes its token, so it can report nothing anymore, and keeps what it reported. Deleting your account deletes your machines and everything they reported.

## How long we keep it

We keep your data as long as you have an account or a workspace. Every night we make a backup of the database, and we keep each backup for 30 days. When you delete a workspace or your account, its data is removed from the database at once and leaves the backups within 30 days, when the last backup that contains it expires.

## Deleting your data

- To delete a workspace with all its clients, projects, hours and invoices, its owner opens Settings and chooses to delete the workspace, typing its name to confirm.
- To delete your account, open your profile and choose to delete the account, typing your email address to confirm. Workspaces you own alone are deleted with it; if you own a workspace that has other members, hand over the ownership or delete the workspace first.

Deleting cannot be undone. The law may oblige you to keep your invoices for years, so download them before you delete a workspace.

## Your rights

You have the right to see, correct and delete your personal data, to receive it in a common format, to object to its processing and to have it restricted. Most of this you can do yourself in Huygen. For anything else, contact Bold Innovations BV through boldinnovations.io. You also have the right to complain to the Dutch supervisory authority, the Autoriteit Persoonsgegevens.

## Changes

We may change this statement, for example when we add a service that processes data. We publish every change on this page, and tell you in advance by email when a change matters to you.
