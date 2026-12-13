# Set up the Google Sheet

About 20 minutes. You need a Google account; the emails go out from it, and the
data lives in it. A personal Gmail account works.

## 1. Make the Sheet

1. Go to https://sheets.new and name the Sheet, for example **Booth sign-up 2027**.
2. Don't share it. Leaders use the leader pages, not the Sheet.

## 2. Paste the code

1. In the Sheet: **Extensions > Apps Script**.
2. Click **Untitled project** at the top and rename it **Booth sign-up**.
3. In `Code.gs`, delete what's there and paste the whole of
   `backend/dist/Code.gs` from this repository. Press Ctrl+S.

## 3. Run setup once

1. In the toolbar, pick **setup** from the function menu and click **Run**.
2. Google asks for permission. Click **Review permissions**, pick your account,
   then **Advanced** and **Go to Booth sign-up (unsafe)**, then **Allow**.
   "Unsafe" only means Google hasn't reviewed a script you wrote yourself. It
   asks to see this spreadsheet, send email as you, and run on a schedule (for
   reminders).
3. Go back to the Sheet and reload it. A **Booth sign-up** menu appears, and
   the tabs are there: Settings, Troops, Leaders, Families, Scouts, Adults,
   Booths, Shifts, Needs, Signups, Log.

## 4. Publish it as a web app

1. In Apps Script: **Deploy > New deployment**.
2. Click the gear next to "Select type" and pick **Web app**.
3. Description: `Booth sign-up`. **Execute as: Me**. **Who has access: Anyone**.
4. Click **Deploy**, then copy the **Web app URL** (it ends in `/exec`).
5. Check it: open that URL in a browser. You should see
   `{"ok":true,"service":"booth-signup","version":1}`.

"Anyone" means the page can reach it without a Google sign-in. That's safe:
every request must carry a private family or leader link, and the code checks
it before doing anything.

Put the URL into `site/config.js` (see [04-github-pages.md](04-github-pages.md)).

## 5. Settings

On the **Settings** tab, fill in:

* `site_url`: the page's address, ending in a slash, for example
  `https://YOUR-GITHUB-NAME.github.io/booth-signup/`.
* The ratio numbers (`default_scouts_max`, `default_adults_min`,
  `default_adults_max`, `registered_adults_min`) from the council's Booth
  Reference Guide.

Everything else has a sensible default. Each setting has a note beside it.

## 6. Add your troop

**Booth sign-up > Add a troop**. Type the troop name as families should see it
(`Troop 1234`), the first leader's name (usually the troop cookie coordinator)
and email. The email becomes the reply-to address on emails to that troop's
families.

You get a **leader link** and a six digit **leader passcode**. Write the
passcode down: only a scrambled copy (a hash) is kept, so it can't be shown
again. Open the link on your phone, enter the passcode once, and bookmark it.

Add co-leaders with **Booth sign-up > Add a leader to a troop**. Send each one
the link and the passcode by different routes, for example the link by email
and the passcode by text or in person. **Show leader links** lists the links
again. **New leader passcode** makes a new passcode for a leader who lost theirs
or locked their link (10 wrong tries), and the old one stops working.

If a leader link is ever shared by mistake, set `active` to `no` on that
leader's row in the Leaders tab (it stops at once), then add them again for a
new link.

Then, from the leader link: **Families > Add a family** for each family, and
send each one its link (Copy, Email or Text).

## 7. Turn on reminder emails

**Booth sign-up > Turn on daily reminder emails**. Every day around 5 PM
(setting `reminder_hour`), families who chose email get a reminder about the
next day's shifts. Families who chose text show up on the leader **Texts**
page instead.

## Updating the code later

1. Paste the new `backend/dist/Code.gs` over the old one and save.
2. **Deploy > Manage deployments**, pick the deployment, click the pencil,
   set **Version: New version**, click **Deploy**.

The web app URL stays the same, so nothing else changes. If you skip step 2,
the site keeps running the old code.

3. Run **Booth sign-up > Set up or repair the sheet**. It adds any new tabs,
   columns or settings a newer version needs, and never removes anything.

If the update adds leader passcodes (December 2026), leaders who were added
before it need one: run **Booth sign-up > New leader passcode** for each. Until
then their link says a passcode isn't set yet.

## Limits to know

* A free Google account can send email to about 100 recipients a day.
* Speed: pages open in about a second, from a quick copy of the data that
  Google keeps for up to an hour. Saving (a sign-up, a drop, a leader change)
  takes about 5 seconds, because it always reads the Sheet itself, so a stale
  copy can never overfill a shift. The first page after a quiet spell also
  takes about 5 seconds while the copy is rebuilt.
* Editing a cell in the Sheet by hand throws the copy away at once. Deleting
  rows or tabs doesn't, so the site can show the old rows for up to an hour;
  run **Booth sign-up > Set up or repair the sheet** to refresh it right away.
* Sign-ups are handled one at a time, so two families can't both take the last
  spot.
* **Log** records every change (who, what, when). It is written, never read by
  the site.

## After the season

Download a copy if you want one (**File > Download**), then delete the Families,
Scouts, Adults and Signups rows, or delete the whole Sheet. Turn off the
reminders from the menu.
