# Try it locally

This runs on your computer with fake data. No Google account or internet
needed.

## Start

```powershell
node tools/dev-server.js --reset
```

`--reset` starts fresh with demo data. Leave it off to keep your changes from
last time.

Open http://localhost:8790/ and pick a link:

| Link | What to look at |
| --- | --- |
| Leader, Troop 1111 | Coverage, adding a booth (tick Troop 2222 to share it), rosters, Came and No show, Cancel and notify |
| Leader, Troop 2222 | The same joint booths from the other troop: its own spots only, and it can't edit the host's booth |
| Family, Troop 1111 (Rivera) | Sign up, drop, Add to calendar, Your family (add an adult), How we reach you |
| Family, Troop 2222 (Rivera, same parent) | The menu at the top that switches between one parent's two troops |
| Family, Troop 2222 (Lee) | A joint booth from the other troop's side |

Open a second link in the same browser and both are kept. Switch with the menu
at the top.

## Emails

Nothing is sent. Every email goes to `local/outbox.txt` instead, which you can
also read at http://localhost:8790/dev/outbox.

## Pretend it's another day

Reminders and drop cutoffs depend on the date. To test them, start the server
with a made-up time:

```powershell
$env:BOOTH_NOW = '2027-01-29T17:00'; node tools/dev-server.js
```

Close that terminal, or run `Remove-Item Env:BOOTH_NOW`, to go back to the
real time.

## Tests

```powershell
node --test
```

`tests/core.test.js` checks the rules. `tests/gas.test.js` runs the real
`backend/dist/Code.gs` against a fake Google Sheet, so the Google side is
tested before you paste it. After changing anything in `backend/`, rebuild the
bundle (the tests fail until you do):

```powershell
node tools/build-gas.js
```
