# Verification of issue #365, PR #370, head 56a6628

## Provider help pages, fetched on 23 Dec 2026

| Provider | Matches the guide | Not named on the help page |
| --- | --- | --- |
| iCloud (icloud.com and iPhone) | yes | that the link starts with `webcal://`; the page calls the icon "Calendar Information button" |
| Proton Calendar | yes | nothing |
| Fastmail | yes | nothing |
| Nextcloud | yes | "Copy subscription link" and "Delete share link"; both are strings of the Nextcloud Calendar app (`l10n/en_GB.json`) |
| Google Calendar | yes | nothing |
| Outlook.com | yes | a separate copy step |

No claim in the guide was contradicted by a page. The iPhone page was only partly returned verbatim; its steps were checked against a summary of the rest.

The guide, self hosting guide and glossary screenshots are rendered locally from the branch with the GitHub markdown API.
