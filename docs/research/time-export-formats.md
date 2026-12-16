# Time export formats of Harvest, Toggl, Clockify and Kimai

Researched 2026-12-16 for the recognition of uploaded CSV exports (#193). Huygen recognises an export by its header row and fills in the column mapping; the user can change it. Where a vendor documents a column list in prose only, the header below is from a sample and is marked as such. A new header or a different export template is simply not recognised, and the file gets an empty mapping.

## Harvest

Detailed time report, CSV.

Header (20 columns), from a real export shown in a third-party post:
`Date,Client,Project,Project Code,Task,Notes,Hours,Hours Rounded,Billable?,Invoiced?,First Name,Last Name,Roles,Employee?,Billable Rate,Billable Amount,Cost Rate,Cost Amount,Currency,External Reference URL`

- Date: `YYYY-MM-DD`.
- Hours: decimal hours (`1.92`). `Hours Rounded` holds the rounded value; Huygen reads `Hours`.
- `Billable?` and `Invoiced?`: `Yes` or `No`.
- `Billable Rate` and amounts: plain decimals. `Currency` is text with the code last, such as `British Pound - GBP`; Huygen reads the code.
- The person is split over `First Name` and `Last Name`, so no person column is mapped.
- Project Code is dropped from the export when project codes are hidden in the account settings (Harvest help, account preferences).

Sources:
- Apps On The Move, "Migrating from Harvest to Org mode for time tracking": https://www.appsonthemove.com/blog/migrating-from-harvest-to-org-mode-for-time-tracking/ (header and sample rows)
- Harvest help, "Exporting data": https://support.getharvest.com/hc/en-us/articles/31625325401229-Exporting-data
- Harvest help, "Customizing account preferences" (rounded and unrounded columns, project codes). The article returned 403 to our fetch; its content is known through search results only.

Not confirmed: the header has not been checked against an export of a current account, and the values of `Invoiced?` other than `No` come from the vendor's naming, not from a sample.

## Toggl Track

Detailed report, CSV (the Time logs report in newer versions).

Header, from a third-party sample file; Toggl's own documentation lists the columns in prose and in images only:
`User,Email,Client,Project,Task,Description,Billable,Start date,Start time,End date,End time,Duration,Tags,Amount (EUR)`

- Start date: `YYYY-MM-DD` in the sample; Toggl writes dates in the user's profile format (the Reports API accepts `date_format` values such as `MM/DD/YYYY`, `DD-MM-YYYY`, `YYYY-MM-DD`, `DD/MM/YYYY`, `DD.MM.YYYY`).
- Start time and End time: `HH:MM:SS`, 24 hours. "CSV exports keep the seconds" (Toggl docs).
- Duration: `HH:MM:SS` in the sample; the API's `duration_format` is `classic`, `decimal` or `improved`, and the profile setting decides.
- Billable: `Yes` or `No` (the importer accepts y/n, yes/no, 1/0).
- `Amount (EUR)`: the currency is in the header name, so the column cannot be mapped to Huygen's amount and currency fields. It is left out, and the preview asks for a rate per project.
- No invoiced column. The export columns depend on the column picker.

Sources:
- Toggl, "Exporting reports from Toggl": https://docs.toggl.com/exporting-reports-from-toggl
- Toggl, CSV import guide: https://support.toggl.com/toggl-track-csv-import-guide
- Toggl Reports API, exports: https://engineering.toggl.com/docs/track/reports/exports/
- Hourbank sample file (header and rows): https://gethourbank.com/tools/toggl-detailed-sample.csv

## Clockify

Detailed report, CSV (Basic plan or higher).

Clockify documents the columns in prose and shows the example CSV as an image. The header below follows the documented fields and the usual export; it was not read from a verbatim sample and is the least certain of the four:
`Project,Client,Description,Task,User,Group,Email,Tags,Billable,Start Date,Start Time,End Date,End Time,Duration (h),Duration (decimal),Billable Rate (USD),Billable Amount (USD)`

- Dates and times follow the user's profile settings: `MM/DD/YYYY`, `DD/MM/YYYY` or `YYYY-MM-DD`, and 12 or 24 hours. Huygen asks the user to choose when a file's dates fit two orders.
- `Duration (h)` is `HH:MM:SS`; `Duration (decimal)` is decimal hours. Huygen reads the decimal one.
- Billable: `Yes` or `No`.
- Rate and amount carry the currency in the header name, so they are left out, like Toggl's amount.
- No invoiced column is documented. `Group` appears only when enabled in the export settings. Approval columns are optional extras.

Sources:
- Clockify help, "Detailed report": https://clockify.me/help/reports/detailed-report
- Clockify help, "Customize report exports": https://clockify.me/help/reports/customize-exports
- Clockify help, "Exporting reports": https://clockify.me/help/reports/exporting-reports

## Kimai

Timesheet export, CSV. The columns come from the export template, so the layout can differ per installation.

Header of the default export, from a user's export in a Kimai discussion (2021) and the importer documentation (1.30), which share the same names:
`Date,From,To,Duration,Rate,Internal rate,User,Name,Customer,Project,Activity,Description,Exported,Tags,Hourly rate,Fixed rate`

- Date: `YYYY-MM-DD`. From and To: `HH:MM`, 24 hours.
- Duration: seconds (`7200`). A plain number would be read as hours by Huygen, so the duration column is not mapped; the time comes from From and To, also past midnight.
- Exported: `Open` or `Exported` in the sample; the importer documents `0` and `1`. Huygen reads exported time as invoiced.
- Rate and Hourly rate: text with the currency inside (` EUR 142.50 `), so they are left out.
- No billable column in these samples.

Sources:
- Kimai documentation, "Export": https://www.kimai.org/documentation/export.html
- Kimai documentation, "Importer" (1.30.0): https://www.kimai.org/documentation/1.30.0/plugin-import.html
- Kimai discussion 2353, a sample export: https://github.com/kimai/kimai/discussions/2353

## What Huygen recognises

| Tool | Recognised when the header has | Mapped |
| --- | --- | --- |
| Harvest | `Hours`, `Billable?`, `Invoiced?`, `First Name` | date, client, project, task, duration, note, billable, rate, currency, invoiced |
| Toggl | `Start date`, `Start time`, `Duration`, `Billable`, `User` | date, client, project, task, person, duration, start, end, note, billable |
| Clockify | `Start Date`, `Duration (decimal)`, `Billable` | date, client, project, task, person, duration, start, end, note, billable |
| Kimai | `Customer`, `Activity`, `From`, `To`, `Exported` | date, client, project, task, person, start, end, note, invoiced |
