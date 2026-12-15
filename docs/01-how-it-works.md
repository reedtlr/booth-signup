# How it works

## Families

Each family gets a **private link**. No account, no password: the link is the
key, so it goes only to that family. The phone remembers it, so next time the
plain site address opens their sign-up.

Their page has three parts:

* **Your shifts:** what they signed up for, with the address, a map link, Add
  to calendar (with a reminder 2 hours before), and Drop.
* **Pick a shift:** a month calendar first, with each booth day marked Open or
  Full; tap a day to see just that day's booths. Below it, every confirmed
  booth for their troop, joint booths included. Each shift shows who's coming
  (first name and last initial) and what it still needs. One tap signs up a scout and her adult, or several
  scouts at once. Each scout gets her own spot, hours and Smart Booth Divider
  credit.
* **Your family:** their scouts and adults. Families can add, change and
  remove their own adults, like a second parent or a grandparent, with an
  optional email for each. Each adult with an email picks which booth emails
  they get: only shifts they're signed up for, or every shift the family signs
  up for. You get an email when a family adds someone, so you can check they've
  signed the Booth Guide for Girls and Caregivers. Scouts stay leader-only,
  since they have to be registered. To keep adults leader-only too, set
  `families_edit_adults` to no.
* **How we reach you:** the family email, which gets every email about the
  family's shifts. They can change it.

Families can drop a shift online until 24 hours before it starts (setting
`drop_cutoff_hours`). After that the page tells them to contact the troop
cookie coordinator, who also gets an email whenever a family drops.

A parent with scouts in two troops gets two links. The phone keeps both, and a
menu at the top switches between them.

## Leaders

Each leader gets a private **leader link** and a six digit **passcode**, both
made from the Sheet menu. The page asks for the passcode once on each phone and
remembers it, so a forwarded leader link opens nothing on its own. Ten wrong
tries lock the link until the Sheet owner makes a new passcode. To use links
alone, set `leader_passcodes` to `no`.

The leader pages:

* **Coverage:** every shift in the next 4 weeks (setting `days_ahead_admin`),
  in plain words: Open, Needs 1 more adult, Needs scouts, Covered, Full. If
  nothing is booked that soon, it shows the next booth instead. The same
  month calendar as Booths is at the top; tap a day to see just that day,
  however far out it is.
* **Booths:** a month calendar with each booth day marked Needs, Covered or
  Requested, then the list. Add a booth in about a minute (place, address, date, hours, shift
  length, where it came from, Requested or Confirmed). It splits itself into
  shifts of 1 to 8 hours, or stays one shift for the whole booth. Families only
  see Confirmed booths. Each shift has three numbers per troop: most scouts,
  adults needed, and most adults. Leave a most blank for no limit. Adults
  needed only decides whether the shift counts as covered.
* **Booth roster:** who's coming, adult phone numbers, Came and No show, Add
  people, Change spots, the Smart Booth Divider list and the Golden Ticket
  checklist. It prints. If two scouts share a first name and last initial, the
  roster adds a parent's first name, like "Ava K. (Dana's family)", so the
  right girl gets the credit.
* **Families:** listed by last name. Add a family with its scouts (first name, last initial, grade
  level) and adults (name, email, mobile, and whether they get emails about
  every family shift or only their own). Send each family its link with
  Copy link or Email link, or make a new link if one gets shared by mistake. A
  family with no email at all shows a **No email** tag, since they won't get
  confirmations, reminders or cancellations.
* **Totals:** shifts and hours for each scout this season.

Once a booth has sign-ups, its date and times are locked so nobody's shift
moves under them. To change them, cancel the booth and add a new one.

### Cancel and notify

On a booth's roster, for a booth that falls through, even the same day. It
first shows what will happen: how many families are signed up, who gets an
email, and anyone with no email on file, with a phone number to call. You can
add a short note, like "The store asked us not to come today."

Nothing changes until you tap **Yes, cancel**. Then the booth is cancelled and
those families get an email right away. You also get a short message for your
troop group chat, with no names or links in it, ready to copy. On a joint booth
the other troop's leader gets an email too.

## Joint booths

The troop with the booth adds it and ticks the other troop. On every shift:

* Each troop has **its own spots** (scouts and adults) and its own coverage.
* Each troop's leaders manage their own spots, people and attendance. Only the
  host troop can edit or cancel the booth.
* Set a troop's spots to 0 on a shift to take that troop off it. That's how two
  troops split a booth by time, one in the morning and one in the afternoon.
* Families in both troops see who's coming from each troop by first name and
  last initial. Phone numbers are for leaders only.
* Each troop gets its own Smart Booth Divider list. How the troops split
  cookies and money is up to them; the site only handles people.

Joint booths only work between troops in the same Google Sheet. See
[05-other-troops.md](05-other-troops.md).

## Email

Families hear by email only, at the family email plus any adult who asked
(see Your family above). Each person gets their own copy, and an address
shared by two people gets one.

* **A confirmation** when they sign up (setting `email_confirmations`).
* **A reminder** before their shift, once you turn on daily reminders from the
  Sheet menu (settings `reminder_days_before` and `reminder_hour`).
* **A notice right away** if a booth they signed up for is cancelled.

The troop contact gets an email when a family drops a shift
(`email_leaders_on_drop`) or adds an adult (`email_leaders_on_new_adult`).

Troop news goes wherever the troop already talks, like a group chat. Never
post a family's private link there.

Emails come from the Google account that owns the Sheet, with the troop
contact as the reply-to address. A free Google account can send about 100
emails a day, which is plenty for a troop or two.

## The demo

Add `#demo` to the site's address to try it with two made-up troops and a few
made-up families. It runs in the browser and sends nothing. Send it to any
leader who wants a look.

## Privacy

* Scouts: first name, last initial and grade level only. Never a last name,
  age or school.
* Everything is behind private links. No ads, no analytics, and nothing loads
  from other sites. The only page anyone can open is the demo, and it's all
  made up.
* Families never see another family's email or phone. Leaders see adult phone
  numbers on the rosters for their booths.
* The data lives in one Google Sheet in the owner's account. Share it with as
  few people as possible; leaders use the leader pages instead.
* After the season, clear the Families and Adults tabs, or delete the Sheet.

## Settings

These are on the Settings tab of the Sheet. Check these first:

| Setting | Default | What it does |
| --- | --- | --- |
| `site_url` | (blank) | The page's address, ending in a slash. Used in links and emails. |
| `default_scouts_max` | 6 | Most scouts per troop per shift, for new booths. Blank means no limit. |
| `default_adults_min` | 2 | Adults each troop needs for a shift to count as covered. Parents and guardians count. |
| `default_adults_max` | (blank) | Most adults per troop per shift. Blank means no limit. |
| `drop_cutoff_hours` | 24 | Families can drop online until this many hours before. |
| `fair_share_until` | (blank) | Optional date. Until then, each scout gets at most `fair_share_weekend_max` weekend shifts. Leaders can still place anyone. |
| `require_family_adult` | no | yes: a scout's own family must send one of the adults. |
| `families_edit_adults` | yes | Families can add, change and remove their own adults. Scouts are always leader-only. |
| `reminder_days_before` | 1 | How many days ahead the reminder goes out. |

**The ratio numbers are placeholders.** Set them from the council's Booth
Reference Guide before families sign up.
