# Booth sign-up

A cookie booth shift sign-up for Girl Scout troops. Families open a private
link, see the troop's booths, and sign up a scout and an adult for a shift.
Leaders add booths as they come in, see which shifts still need people, print
rosters, and mark who came for the Smart Booth Divider.

It works for one troop or several. Two troops can also share a **joint
booth**, with their own scout and adult spots on every shift.

Free to use, copy and change under the [MIT license](LICENSE). Not affiliated
with Girl Scouts of the USA or any council.

## Demo

https://reedtlr.github.io/booth-signup/#demo has two made-up troops and a few
made-up families. It runs in your browser and sends nothing.

## Try it now

Needs [Node.js](https://nodejs.org) 18 or newer.

```powershell
node tools/dev-server.js --reset
```

Open http://localhost:8790/ and pick a link. The data is fake and lives in
`local/`. Emails go to `local/outbox.txt` instead of being sent.

Run the tests:

```powershell
node --test
```

## How it fits together

| Piece | Where | What it does |
| --- | --- | --- |
| The page | `site/` | Plain HTML, CSS and JavaScript, hosted free on GitHub Pages. |
| The rules | `backend/core.js` | Who can sign up where, spots, coverage, emails. The same file runs in Google and in Node. |
| The Google side | `backend/sheet.js` | Reads and writes the Google Sheet, sends email and daily reminders. |
| The bundle | `backend/dist/Code.gs` | `core.js` and `sheet.js` in one file to paste into Apps Script. Build it with `node tools/build-gas.js`. |
| Local testing | `tools/dev-server.js` | Serves `site/` and stands in for Google, using a JSON file. |
| Tests | `tests/` | The rules, plus the Google side run against a fake Sheet. |

## Guides

1. [How it works](docs/01-how-it-works.md)
2. [Try it locally](docs/02-try-it-locally.md)
3. [Set up the Google Sheet](docs/03-google-setup.md)
4. [Put the page on GitHub Pages](docs/04-github-pages.md)
5. [Add another troop, or give a troop its own copy](docs/05-other-troops.md)

## The one rule

**Girls' information stays private.** Scouts are first name and last initial
only, behind private links. Never on a public page and never in this
repository. The real data lives in a Google Sheet in the owner's account; this
repository has code and fake demo data only.
