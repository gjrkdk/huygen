# Connect an agent

Huygen serves an MCP server, so an agent such as Claude, Claude Code or Cursor can read your clients, projects, time and invoices, log time and prepare invoices for you. You give the agent one address; it signs in through Huygen, where you choose what it may do.

## The address

The address is the one you open Huygen at, with `/mcp` after it:

- **Hosted Huygen:** the address of your Huygen with `/mcp`, such as `https://huygen.example.com/mcp`.
- **Self hosted Huygen:** the address your users open it at, with `/mcp`. When you run it on your own machine with `pnpm dev`, that is `http://localhost:3000/mcp`. Huygen announces the address in `BETTER_AUTH_URL` when it is set, and otherwise the address each request came to; see [Connect an MCP client](../README.md#connect-an-mcp-client) in the README. An agent that runs on your own computer, such as Claude Code or Cursor, can reach a Huygen on `localhost`. Claude on the web and in the desktop app connects from Anthropic's servers, so it needs an address on the internet over HTTPS.

Nothing else is needed: no API key, client id or secret. The agent registers itself with Huygen the first time it connects.

## Connecting

### Claude

1. In Claude, open **Settings**, then **Connectors**, and choose **Add custom connector**.
2. Give it a name, such as Huygen, and the address, such as `https://huygen.example.com/mcp`. Leave the advanced settings empty.
3. Choose **Connect**. Claude opens Huygen, which asks you to sign in when you are not, and then shows the consent page.

On a Team or Enterprise plan an owner adds the connector for the organisation first; each member then connects it for themselves.

### Claude Code

Add the server from a terminal:

```sh
claude mcp add --transport http huygen https://huygen.example.com/mcp
```

Then run `/mcp` in Claude Code, pick `huygen` and choose to authenticate. Claude Code opens Huygen in your browser for the consent page. Add `--scope user` to the command to use Huygen in every project, not only the current one.

### Cursor

Add Huygen to `~/.cursor/mcp.json` to use it in every project, or to `.cursor/mcp.json` in one project:

```json
{
  "mcpServers": {
    "huygen": {
      "url": "https://huygen.example.com/mcp"
    }
  }
}
```

Open **Cursor Settings**, then **MCP**. Huygen shows as needing a login; choose it to open Huygen in your browser for the consent page.

## The consent page

Huygen shows which app asks for access, to which workspace, and the host it sends you back to. The app's name is what the app says about itself, so check that the host is the one you expect. Choose one of two access levels and allow it:

- **Read only:** the app can read clients, projects, time and invoices, and change nothing. Every tool that is not a reading tool is refused with a message that says the app has read only access.
- **Full access:** the app can do what you can do in this workspace, with every tool below that your role allows.

The app acts as you, in that one workspace, with your role there. Every change it makes is in the audit log with the app's name, and time it logs or changes shows its source in the time list, such as "via Claude (MCP)". The source never appears on an invoice.

To change the access level, revoke the app and connect it again.

## What an app may do for a member

An app has the role of the person who connected it: the owner, an admin or a member. The owner and admins can use every tool. A member's app can do what the member can do in the app, and no more:

- **It reads clients, projects and tasks by name only.** `list_clients` gives the names, without address, VAT number, tax treatment, language, currency or email addresses. `list_projects` gives the projects with their client and tasks, without rates.
- **It works with the member's own time only.** With full access it logs time with `log_time`, and changes and deletes the member's own entries with `update_time_entry` and `delete_time_entry`. Time of someone else cannot be read, changed or deleted, and `log_time` refuses a `personId` of someone else. `get_time_summary` sums only the member's own time, in hours, without amounts.
- **It works with the member's own calendar and activity suggestions only.** Suggestions belong to the person who connected their calendar, GitHub or Linear; nobody else in the workspace sees them, the owner and admins included.
- **It sees no rates and no amounts.** What it reads leaves out hourly rates and amounts.
- **It is refused on invoices, clients, projects, tasks, rates and the team.** `list_unbilled_time`, `list_invoices`, `get_invoice`, `create_invoice_draft`, `mark_invoice_paid`, `finalise_invoice`, `send_invoice`, `credit_invoice`, `create_client`, `create_project` and `list_team` answer with an error that gives the reason, such as "Only the owner and admins work with invoices." or "Only the owner and admins add or change clients."

A member who is removed from the workspace, or leaves it, loses their connected apps for that workspace at once: the next call is refused.

## Connected apps

**Settings** lists every connected app under **Connected apps**, with its workspace, its access level and when it was last used. **Revoke** ends its access at once: its next call is refused, and connecting it again asks you anew.

## Tools

Every tool answers with structured data and a short text for the model. Amounts and dates are written as in the app, and a tool that fails gives the same message the app would show.

### Reading tools

Free to use, also with read only access.

| Tool | What it does |
| --- | --- |
| `list_clients` | Lists the clients with their address, VAT number, tax treatment, invoice language, currency and invoice email addresses. |
| `list_projects` | Lists the projects with their client, their hourly rate today, every rate with its start date and the tasks on them. |
| `list_team` | Lists the members of the workspace with their user id, name and role. For the owner and admins. |
| `get_time_summary` | Sums the time in a period per client and per project: all hours, billable hours and their amount, optionally for one client or project. |
| `list_unbilled_time` | Lists the time a draft invoice would take, with what it would bill before tax, optionally for one client and period. |
| `list_invoices` | Lists invoices and credit notes with their number, client, period, total and status, optionally only the open or the overdue ones. |
| `get_invoice` | Shows one invoice or credit note with its lines, the time on them, its totals, its status, its payment date and every send. |
| `list_calendar_suggestions` | Lists your calendar suggestions of a day and the 7 days before it, as the time page shows them. Answers that no calendar is connected until you connect one from your profile. |
| `list_activity_suggestions` | Lists what your activity at GitHub and Linear suggests for a day and the 7 days before it, as the time page shows it: blocks of time, questions how long the work took when there is too little activity for a block, and questions about an empty stretch between work on one project, each block and moment question with the moments it rests on. Names GitHub or Linear when one could not be reached, fails when your calendar could not be reached, and answers that nothing is connected until you connect GitHub or Linear from your profile. |

### Writing tools

Need full access. They prepare and record work, and touch neither money nor clients, so they run without a confirmation.

| Tool | What it does |
| --- | --- |
| `log_time` | Logs your time on a project for a day, with a duration or a start and an end, a note and optionally a task. The owner and admins can log it for another member. |
| `update_time_entry` | Changes one of your time entries, as long as it is not on an invoice. The owner and admins can change anyone's. |
| `approve_calendar_suggestion` | Turns one of your calendar suggestions into an hour on a project, optionally with a task, other times or another note, as the time page does. |
| `ignore_calendar_suggestion` | Ignores one of your calendar suggestions, so it is not suggested again. |
| `approve_activity_suggestion` | Turns one of your activity suggestions into an hour on a project, optionally with a task, other times or another note, as the time page does. A question how long the work took needs a duration, or a start and an end; for an empty stretch, approving means yes. |
| `ignore_activity_suggestion` | Ignores one of your activity suggestions or questions, so it does not come back. |
| `create_client` | Adds a client, with the same details and checks as the app. |
| `create_project` | Adds a project for a client with an hourly rate. |
| `create_invoice_draft` | Makes a draft invoice for a client and a period, as the app does. It never finalises or sends it. |
| `mark_invoice_paid` | Marks a finalised invoice as paid on a payment date, or changes that date. It moves no money. |

### Tools that ask for a confirmation

Need full access. What they do touches money or clients, or cannot be undone, so each works in two steps:

1. Called without a confirmation code, the tool changes nothing. It answers with a preview of what would happen and a confirmation code.
2. Called again with that code, it does what the preview showed.

A code is valid for 10 minutes and works once, for that one tool and that one invoice, credit note or time entry. It is refused when what the preview showed has changed in the meantime, such as other recipients or another total. These tools also carry the MCP hint that they are destructive, so most clients ask you before every call as well.

| Tool | What it does |
| --- | --- |
| `finalise_invoice` | Finalises a draft: it gets the next invoice number, its dates are fixed and its PDF and e-invoice are made. The preview shows the number, the dates and the total. |
| `send_invoice` | Sends a finalised invoice or credit note by email or over Peppol. The preview shows how, to whom (the email addresses, or the Peppol identifier and whether the client can receive on Peppol), the subject and the amount. |
| `credit_invoice` | Credits a finalised invoice in full with a credit note, which frees its time to be changed and invoiced again. The preview shows the credit note's number, date and amount. |
| `delete_time_entry` | Deletes one of your time entries, as long as it is not on an invoice. The owner and admins can delete anyone's. The preview shows the entry. |

## Asking your agent

Some things to try once Huygen is connected:

- "How many hours are on Acme this month?"
- "Log 1.5 hours on the Website project for today: review of the new design."
- "Prepare the invoice for Acme for November, but do not send it yet."
- "What did I do yesterday according to GitHub and Linear? Go through the suggestions with me and log the ones I approve."
- "Which invoices are overdue?"
