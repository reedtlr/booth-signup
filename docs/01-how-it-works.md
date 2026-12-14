# How it works

## Families

Each family gets a **private link**. There's no account and no password: the
link is the key, so it goes only to that family. The page saves the link on
the phone, so next time the plain site address opens straight to their
sign-up.

Families see:

* **Your shifts:** what they signed up for, with the full address, a map link,
  Add to calendar (with a reminder 2 hours before), and Drop.
* **Pick a shift:** every confirmed booth for their troop, joint booths
  included. Each shift shows who is coming from each troop (first name and
  last initial) and what it still needs. One step signs up a scout and the
  adult coming with her, or several. Sisters signed up together each take
  their own scout spot and get their own hours and Smart Booth Divider credit.
* **How we reach you:** the family's email address, which they can change
  (see below).

Families can drop a shift online until `drop_cutoff_hours` before it starts
(24 by default). After that the page tells them to contact the troop cookie
coordinator, and the coordinator gets an email when a family drops.

A parent with scouts in two troops gets two links. Both are saved on the
phone, and a menu at the top switches between them.

## Leaders

Each leader gets a private **leader link** and a six digit **passcode**, both
from the Sheet menu. The page asks for the passcode once on each phone or
computer and remembers it there. So a forwarded leader link alone opens
nothing, and after 10 wrong passcodes the link locks until the Sheet owner makes
a new passcode. Only a salted hash of the passcode is kept in the Sheet. To use
links alone, set `leader_passcodes` to `no`. The leader pages:

* **Coverage:** the next 14 days. Every shift, for every troop on the booth,
  in words: Open, Needs 1 more adult, Needs scouts, Covered, Full.
* **Booths:** add a booth in about a minute (place, full address, date, hours,
  shift length, where it came from, Requested or Confirmed). It splits into
  shifts on its own (1 to 8 hours), or stays one shift for the whole booth.
  Times are picked on the quarter hour. Families only see Confirmed booths.
* **Booth roster:** printable. Who is coming, adult phone numbers (leaders
  only), Came and No show buttons, Add people, Change spots, the list for the
  Smart Booth Divider, and the Golden Ticket checklist. If two scouts in a troop
  share a first name and last initial, leader pages add a family adult's first
  name, like "Ava K. (Dana's family)", so the right girl gets the credit.
* **Families:** add a family with its scouts (first name, last initial, grade
  level) and adults (name, email, mobile number). Copy or email each family
  its link (Copy link also works for a private text from your own phone), or
  make a new link if one gets shared by mistake. A family with no email shows
  a **No email** tag: it gets no confirmations, reminders or booth changes.
* **Totals:** shifts and hours for each scout this season.

Once a booth has sign-ups, its date and times are locked (so nobody's shift
moves under them). Cancel it and add a new one instead.

**Cancel and notify**, on a booth's roster, is for a booth that falls through,
even at short notice. It first opens an "are you sure" box that changes
nothing: the booth, how many families are signed up, which of your families get
an email, and any family with no email on file, with a phone number to call.
Add a note if you like ("The store asked us not to come today"). **Yes, cancel
and email** cancels the booth and emails those families right away, even if
`email_confirmations` is off. **Keep the booth** (or Esc) closes the box. On a
joint booth the partner troop's contact gets an email too, and the box shows
only counts for the partner troop's families. Afterwards the box offers a
short message for your troop group chat, with no names or links, to copy and
paste.

## Joint booths

The host troop adds the booth and ticks the partner troop. Then on every shift:

* Each troop has **its own spots** (scouts, adults needed, adult spots) and
  its own coverage status. Each troop's girls have their own adults.
* A troop's leaders change **their own** spots, people and attendance. Only
  the host troop edits or cancels the booth.
* Setting a troop's spots to 0 on a shift takes that troop off it. That is how
  two troops split a booth by time (one morning, one afternoon).
* Families of both troops see who is coming from each troop, by first name and
  last initial. Phone numbers are for leaders only.
* Each troop gets its own Smart Booth Divider list. How the troops split
  cookies and money stays the way they arrange it; the site only handles people.

Joint booths work between troops in the **same** sign-up (the same Google
Sheet). See [05-other-troops.md](05-other-troops.md).

## Email

The sign-up reaches families by email only. Families see their address on
their page and can change it; leaders set it on the Families page.

* **A confirmation** when they sign up (setting `email_confirmations`).
* **A reminder** before their shift, once daily reminders are turned on from
  the Sheet menu (settings `reminder_days_before` and `reminder_hour`).
* **A notice right away** if a leader cancels a booth they signed up for.

News for the whole troop goes wherever the troop already talks, such as a
group chat. Never paste a family's private link in a group chat.

Google sends emails from the Google account that owns the Sheet, with the
troop contact as the reply-to address. A free Google account can email about
100 recipients a day, plenty for a troop or two.

## The demo

Add `#demo` to the site's address to try everything with two made-up troops
(1111 and 2222) that share booths, and a few made-up families. It runs the same
rules as the real sign-up, inside the browser: nothing goes to Google, no email
is sent, and changes stay on that device until "Start the demo over".
It is the easiest thing to send a leader who is curious.

## Privacy

* Scouts: first name, last initial and grade level only. Never a last name,
  age or school.
* Everything is behind private links. Nothing is on a public page, there are
  no ads, no analytics, and the page loads nothing from other sites. The one
  page anyone can open is the demo, and everything in it is made up.
* Families never see another family's email or phone. Leaders see adult phone
  numbers on rosters for their booths.
* The data lives in one Google Sheet in the owner's Google account. Share the
  Sheet with as few people as possible: leaders don't need it, they have the
  leader pages.
* After the season, clear the Families and Adults tabs (or delete the Sheet).

## Settings

On the Settings tab of the Sheet. The ones to check first:

| Setting | Default | What it does |
| --- | --- | --- |
| `site_url` | (blank) | The page's address, ending in a slash. Used in links and emails. |
| `default_scouts_max` | 3 | Scout spots per troop per shift, for new booths. |
| `default_adults_min` | 2 | Adults each troop needs on a shift. Parents and guardians count. |
| `drop_cutoff_hours` | 24 | Families drop online until this many hours before. |
| `fair_share_until` | (blank) | Optional date. Before it, each scout gets at most `fair_share_weekend_max` weekend shifts (families only; leaders can still place anyone). |
| `require_family_adult` | no | yes: a family signing up a scout must bring one of its own adults. |
| `reminder_days_before` | 1 | Reminders go out this many days ahead. |

**The ratio numbers are placeholders.** Set them from the council's Booth
Reference Guide before families sign up.
