# Add another troop, or give a troop its own copy

There are two ways for another troop to use the sign-up. Before either, send
their leaders the demo: the site's address with `#demo` on the end. They can
try it as a leader and as a family, with made-up troops, and no setup.

| | Join the shared sign-up | Run its own copy |
| --- | --- | --- |
| Joint booths with troops already in it | Yes | No, only with troops in its own copy |
| Where its families' data lives | The shared Sheet (in the owner's Google account) | Its own Google account |
| Setup time for the troop | 2 minutes | About 30 to 45 minutes, no coding |
| Emails come from | The owner's Google account (reply-to: the troop's contact) | Its own Google account |
| Who fixes problems | The owner | The troop, with the guides |

## Join the shared sign-up

Best for a troop that does joint booths with a troop already in it.

1. **Ask first.** Their families' names, emails and phones will sit in your
   Google Sheet. Their leaders should agree to that in writing (an email is
   fine). Offer to export or delete their troop's data any time, and say you
   clear contact details after the season.
2. In the Sheet: **Booth sign-up > Add a troop**. Use their troop name and their
   troop cookie coordinator's name and email.
3. Send the leader link and the leader passcode to that coordinator privately,
   by different routes (the link by email, the passcode by text). They add their own
   families and send their own family links. You never need to touch their
   families.
4. For a joint booth, the troop that has the booth adds it and ticks the other
   troop.

Each troop only sees and manages its own families. On a joint booth, each
troop sees the other troop's people by first name and last initial (leaders
also see adult phone numbers, for booth day).

Watch the email limit: a free Google account sends to about 100 recipients a
day, shared by every troop in the Sheet.

To remove a troop later, set `active` to `no` on the Troops tab. Its links stop
working at once.

## Run its own copy

Best for a troop that doesn't share booths, or wants its data in its own account.

1. The troop follows [03-google-setup.md](03-google-setup.md) in its own Google
   account.
2. Then either:
   * **Use the same website (easiest).** On its Settings tab, set `site_url` to
     the shared page's address, and `api_id` to its own deployment ID: the long
     part of its web app URL between `/s/` and `/exec`. Every link its Sheet
     makes then carries that ID, so the shared page talks to its Sheet, not
     yours. Nothing changes on your side.
   * **Host its own page.** Copy this repository and follow
     [04-github-pages.md](04-github-pages.md).

Joint booths only link up between troops in the same Sheet. Two troops that
share booths should be in one Sheet.

## What to have ready

* Troop name, as families should see it.
* Leader names and emails.
* The family list: contact name, email or mobile number, scouts (first name,
  last initial, grade level), adults (name, phone, registered volunteer or not).
* The council's Booth Reference Guide ratio numbers.
