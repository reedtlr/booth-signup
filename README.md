# Booth sign-up

A free cookie booth shift sign-up for Girl Scout troops. Families open a private
link, see their troop's booths, and sign up a scout and an adult for a shift in
one step. Leaders add booths as they come in, see which shifts still need
people, print rosters, and mark who came for the Smart Booth Divider.

Several troops can share one sign-up, and two troops can share a **joint
booth**: each troop gets its own scout and adult spots on every shift.

A volunteer parent project. Not an official Girl Scouts product, and not
affiliated with or endorsed by Girl Scouts or any council.

## See the demo (no setup at all)

Open the site with `#demo` on the end of its address, for example
https://reedtlr.github.io/booth-signup/#demo. It runs the real rules on two
made-up troops and a few made-up families, inside the browser. Nothing goes to
Google, no email is sent, and no real family is in it. Changes stay on
that phone or computer until "Start the demo over".

## Try it now (2 minutes, no Google account)

Needs [Node.js](https://nodejs.org) 18 or newer.

```powershell
node tools/dev-server.js --reset
```

Open http://localhost:8790/ and click one of the demo links. Everything is fake
data in `local/` on your computer. Emails are written to `local/outbox.txt`
instead of being sent.

Run the tests:

```powershell
node --test
```

## How it fits together

| Piece | Where | What it does |
| --- | --- | --- |
| The page | `site/` | Plain HTML, CSS and JavaScript. Hosted free on GitHub Pages. |
| The rules | `backend/core.js` | Who can sign up where, spots, coverage, emails. Runs unchanged in Google and in Node. |
| The Google side | `backend/sheet.js` | Reads and writes the Google Sheet, sends email, daily reminders. |
| The bundle | `backend/dist/Code.gs` | `core.js` + `sheet.js` in one file to paste into Apps Script. Build with `node tools/build-gas.js`. |
| Local testing | `tools/dev-server.js` | Serves `site/` and answers like Google, from a JSON file. |
| Tests | `tests/` | The rules, plus the Google side run against a fake Sheet. |

## Guides

1. [How it works](docs/01-how-it-works.md): families, leaders, cancel and notify, joint booths, email, privacy
2. [Try it locally](docs/02-try-it-locally.md)
3. [Set up the Google Sheet](docs/03-google-setup.md)
4. [Put the page on GitHub Pages](docs/04-github-pages.md)
5. [Add another troop, or give a troop its own copy](docs/05-other-troops.md)

## The one rule

Girls' information stays private. Scouts are stored and shown as first name
and last initial only, behind private links, never on a public page, and never
in this repository. The data lives in a Google Sheet in the owner's Google
account. This repository holds code and fake demo data only.
