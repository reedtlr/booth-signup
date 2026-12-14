# Add another troop, or give a troop its own copy

Another troop can join your sign-up or run its own copy. Either way, start by
sending their leaders the demo (the site's address with `#demo` on the end).
They can look around as a leader and as a family without any setup.

| | Join your sign-up | Run its own copy |
| --- | --- | --- |
| Joint booths with your troop | Yes | No |
| Where its families' data lives | Your Sheet, in your Google account | Its own Google account |
| Setup time for the troop | 2 minutes | 30 to 45 minutes, no coding |
| Emails come from | Your Google account (reply-to: their contact) | Its own Google account |
| Who fixes problems | You | The troop, using these guides |

## Join your sign-up

Best for a troop that shares booths with yours.

1. **Ask first.** Their families' names, emails and phone numbers will be in
   your Google Sheet, so get their leaders' OK in writing (an email is fine).
   Offer to export or delete their data any time, and say you clear contact
   details after the season.
2. In the Sheet: **Booth sign-up > Add a troop**, with their troop name and
   their troop cookie coordinator's name and email.
3. Send the coordinator the leader link and the passcode separately, for
   example the link by email and the passcode by text. They add their own
   families and send their own family links. You never have to touch their
   families.
4. For a joint booth, the troop with the booth adds it and ticks the other
   troop.

Each troop sees and manages only its own families. On a joint booth, both
troops see each other's people by first name and last initial, and leaders see
adult phone numbers for booth day.

All troops in the Sheet share the free account's limit of about 100 emails a
day.

To remove a troop, set `active` to `no` on the Troops tab. Its links stop
working right away.

## Run its own copy

Best for a troop that doesn't share booths, or wants its data in its own
account.

1. The troop follows [03-google-setup.md](03-google-setup.md) in its own Google
   account.
2. Then either:
   * **Use the same website (easiest).** On its Settings tab, set `site_url` to
     this site's address and `api_id` to its own deployment ID: the long part
     of its web app URL between `/s/` and `/exec`. Its links then carry that
     ID, so the same page talks to its Sheet instead of yours. Nothing changes
     on your side.
   * **Host its own page.** Copy this repository and follow
     [04-github-pages.md](04-github-pages.md).

Joint booths only work between troops in the same Sheet, so two troops that
share booths should use one Sheet.

## What to have ready

* The troop name, the way families should see it.
* Leader names and emails.
* The family list: contact name, email, mobile number, and scouts (first
  name, last initial, grade level). Adults are optional at first: families
  can add their own from their link.
* The ratio numbers from the council's Booth Reference Guide.
