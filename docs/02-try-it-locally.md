# Try it locally

Everything runs on your computer with fake data. No Google account, no
internet needed.

## Start

```powershell
node tools/dev-server.js --reset
```

`--reset` starts over with fresh demo data. Leave it off to keep what you
changed last time.

Open http://localhost:8790/. The home page lists demo links:

| Link | Try |
| --- | --- |
| Leader, Troop 1111 | Coverage, add a booth, tick Troop 2222 to make it joint, roster, Came and No show, Cancel and notify |
| Leader, Troop 2222 | The sister troop's view of the same joint booths: own spots only, can't edit the host's booth |
| Family, Troop 1111 (Rivera) | Sign up, drop, Add to calendar, How we reach you |
| Family, Troop 2222 (Rivera, same parent) | The link switcher at the top: one parent, two troops |
| Family, Troop 2222 (Lee) | A joint booth from the other troop's side |

Opening a second link in the same browser saves both; switch with the menu at
the top right.

## Emails

Nothing is sent. Every email the real thing would send is written to
`local/outbox.txt`, also at http://localhost:8790/dev/outbox.

## Pretend it's another day

Reminders and drop cutoffs depend on the clock. To test them, start the server
with a fake time:

```powershell
$env:BOOTH_NOW = '2027-01-29T17:00'; node tools/dev-server.js
```

Close that terminal (or run `Remove-Item Env:BOOTH_NOW`) to go back to the
real time.

## Tests

```powershell
node --test
```

`tests/core.test.js` checks the rules. `tests/gas.test.js` runs the real
`backend/dist/Code.gs` against a fake Google Sheet, so the Google side is
checked before you paste it. After changing anything in `backend/`, rebuild the
bundle (the tests fail until you do):

```powershell
node tools/build-gas.js
```
