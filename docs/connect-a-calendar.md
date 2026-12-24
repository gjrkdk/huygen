# Connect a calendar

Huygen can suggest hours from the meetings in your calendar. A **calendar link** is an address at your calendar service that gives one calendar, read only. You paste it on your profile, and the meetings of that calendar show up as suggested hours on the time page. Nothing becomes an hour until you approve it.

This works with iCloud (Apple Calendar), Proton Calendar, Fastmail, Nextcloud and any other service that gives a calendar in the iCalendar format, also called iCal or ICS. For Google and Outlook, see [Google and Outlook](#google-and-outlook) first.

## What a link means

**Anyone who has the link can read that calendar**, without signing in: the titles and times of its events, and at most services also the descriptions, the places and the people invited. Treat the link as a password. Huygen does the same: after you add it, your profile shows only the name of the calendar, the host and the last 4 characters. Nobody else in your workspace sees your links or the suggestions from them, not even its owner and admins.

If you do not want to share your private appointments this way, keep your work meetings in a calendar of their own and share only that one.

## Get the link

### iCloud (Apple Calendar)

You need a computer or a tablet, and you have to be the owner of the calendar.

1. Go to [icloud.com/calendar](https://www.icloud.com/calendar) and sign in to your Apple Account.
2. In the sidebar, hold the pointer over the calendar and select the icon next to its name to open its sharing settings. On a tablet, tap the icon to the right of the name.
3. Turn on **Public Calendar**.
4. Select **Copy**. The link starts with `webcal://`; you can paste it in Huygen as it is.

On an iPhone, open the Calendar app, tap the info button next to the calendar in your list of calendars, turn on **Public Calendar** and tap **Share Link** to copy the link.

Apple's own instructions: [on iCloud.com](https://support.apple.com/guide/icloud/share-a-calendar-mm6b1a9479/icloud) and [on iPhone](https://support.apple.com/guide/iphone/share-icloud-calendars-iph7613c4fb/ios).

### Proton Calendar

You need a paid Proton plan and the web app; the mobile apps cannot share a calendar.

1. Sign in at [calendar.proton.me](https://calendar.proton.me).
2. Go to **Settings**, **All settings**, **Calendars** and select the calendar.
3. Under **Share with anyone**, select **Create link**.
4. Choose **Full view**. With **Limited view** the link says only when you are busy, so your suggestions would have no titles.
5. Select **Copy link**.

Proton says that changes to a calendar can take up to 8 hours to show through its links. Proton's own instructions: [How to share a calendar with anyone via a link](https://proton.me/support/share-calendar-via-link).

### Fastmail

1. Open **Settings**, then **Calendars**.
2. Find the calendar in the list and click to edit it.
3. In the **Publish** section, turn on **Full event details**. **Free/busy information** gives only the times you are busy, so your suggestions would have no titles.
4. Copy the URL and click **Save**. The link works only after you save.

Fastmail's own instructions: [Calendar sharing via public URL](https://www.fastmail.com/help/articles/360060590793/).

### Nextcloud

1. In the Calendar app, open the share menu of the calendar.
2. Click **+** next to **Share link**.
3. Open the menu with more actions next to **Share link** and choose **Copy subscription link**. The public link itself opens a web page, which Huygen cannot read; that page gives the subscription link too.

Huygen has to reach your Nextcloud over `https://` on the internet. It refuses an address on a private network, such as a Nextcloud that only answers at home or in the office.

Nextcloud's own instructions: [Publishing a calendar](https://docs.nextcloud.com/server/latest/user_manual/en/groupware/calendar.html#publishing-a-calendar).

### Google and Outlook

If your profile shows **Connect Google calendar** or **Connect Microsoft calendar**, use that instead of a link. The direct connection recognises the meetings you declined or marked as free and leaves them out, and there is no link that can leak. The buttons are there when the server you use has been set up for them.

Google and Outlook have a link of this kind too, for a server without the direct connection:

- **Google Calendar:** on a computer, open **Settings**, click the calendar under **Settings for my calendars**, then **Integrate calendar**, and copy the **Secret address in iCal format** ([Google's instructions](https://support.google.com/calendar/answer/37648?hl=en)).
- **Outlook.com and Outlook on the web:** open **Settings**, **Calendar**, **Shared calendars**. Under **Publish a calendar**, choose the calendar and how much detail to show, select **Publish** and copy the ICS link, not the HTML link ([Microsoft's instructions](https://support.microsoft.com/en-us/outlook/share-your-calendar-in-outlook-com)).

With a work or school account, your organisation may not allow such a link. Do not add a link for a calendar you also connected directly: its meetings would be suggested twice.

## Add it to Huygen

1. Open your profile and find **Calendar links** under **Calendar**.
2. Paste the link, starting with `webcal://` or `https://`, and choose **Add calendar link**. Huygen reads it once, and says why when it cannot use it.
3. Open the time page. The meetings of the day you look at and the 7 days before it are there as suggestions, with the name of the calendar.

You can add up to 5 links, each for a calendar of at most 5 MB.

## What to expect

- **A new or changed meeting can take 5 minutes to show.** Huygen keeps what it read for 5 minutes before it reads the link again. Some services take longer themselves to put a change in the link.
- **A link cannot tell a meeting you declined.** Huygen does not know which of the invited people you are, so a declined meeting can be suggested when your calendar still holds it. Ignore it and that meeting does not come back; a repeating meeting is suggested again on its next day.
- **Free and cancelled meetings are left out only when the link says so.** iCloud does not say it, so there every meeting with a time can be suggested.
- **All day events are never suggested.**

## End a link

There are two ends to a link, and they do different things.

**At your calendar service** you stop the sharing itself, so the link stops working for everyone who has it:

- **iCloud:** open the sharing settings of the calendar and turn off **Public Calendar**.
- **Proton Calendar:** open the calendar's settings and choose **Delete link** in the **Actions** menu of the link.
- **Fastmail:** turn the link off in the **Publish** section of the calendar, or choose **Reset URL** for a new one.
- **Nextcloud:** choose **Delete share link** in the same menu.
- **Google Calendar:** choose **Reset** at the secret address, which gives a new one.
- **Outlook:** choose **Unpublish** under **Publish a calendar**.

**In Huygen** you choose **Remove** next to the link on your profile. Huygen then deletes the link and stops reading the calendar at once. Hours you approved stay. The link itself keeps working for anyone else who has it, until you end it at your calendar service.

**The link of an iCloud calendar never changes.** Turning Public Calendar off and on again gives the same link. If the link leaked, turn Public Calendar off, make a new calendar, move your events to it and share that one.
