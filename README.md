# GiftSplit

**Draw a Secret Santa and split a group gift in one free page. No accounts, no sign-up, no server.**

Live: **https://joshuayeung-cs.github.io/giftsplit/**

GiftSplit does the two jobs that come up every December:

1. **Secret Santa draw.** Type the names, keep couples or housemates apart, and get one private link
   per person. Each link shows only that person who they are buying for, behind a tap-to-reveal button.
   Nobody draws themselves, and with four or more people no two people just swap gifts with each other (when the exclusions allow it).
   The organizer never sees the full list, and no emails are sent.
2. **Group gift splitter.** Log who paid for the gift, the dinner or the wrapping paper, and who each
   cost is shared between. GiftSplit works out the **fewest payments** that settle everyone, then
   copies a summary for the group chat or a link that opens the same split on someone else's phone.

## Why it is different

- **Zero accounts.** Many Secret Santa sites want everyone's email address. GiftSplit puts the
  assignment inside the link itself, so you can send it however your group already talks.
- **Nothing leaves your device.** No backend, no analytics, no third-party scripts or fonts. Data lives
  in the URL fragment (the part after `#`, which browsers never send to a server) and in your own
  browser storage.
- **Really the fewest payments.** Many bill splitters match the biggest debtor with the biggest
  creditor, which can take one payment too many. GiftSplit looks for groups of people who can square
  up among themselves first, so it finds the true minimum for groups of up to 14 people with a balance
  (larger groups fall back to the usual method, which never needs more payments than one fewer than the number of people).
- **Works offline** once it has loaded (service worker), installs to a home screen, and follows the
  system light or dark mode.

## Run it

Open `index.html` in a browser. That's it: no build step, no install.

To get offline support too, serve the folder over HTTP:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

It is plain HTML, CSS and JavaScript, so it can be hosted as-is on GitHub Pages or any static host.

## Tests

The draw, the settle-up math and the link encoding are pure functions in `js/logic.js`, tested with
Node's built-in test runner (Node 18 or newer, no packages):

```sh
node --test
```

The tests check, over hundreds of random seeds, that every draw is a valid assignment that respects
every exclusion, that impossible exclusion sets are reported instead of looping, that every expense
splits to the exact cent, that settle-up always zeroes every balance and beats or matches the greedy
method, and that links round-trip names with accents and emoji.

## How the links work

- **Reveal links** (`#/r/...`) carry one person's name, their recipient and the event details. The data
  is lightly scrambled with a random per-link key so the organizer cannot read the recipient at a
  glance while copying links. This is a courtesy, not encryption: someone determined could decode it.
- **Split links** (`#/split/...`) carry the people and expenses. Anyone with the link can see the split.

## Limits

- No reminders or wishlists: GiftSplit never stores anything, so it cannot send anything later.
- If the organizer draws again, the old links stop matching. Send everyone the new ones.
- Each expense is split evenly between the people ticked; uneven shares are not supported yet.

## Project layout

```
index.html            the whole app (three views: Secret Santa, reveal, splitter)
css/style.css         styles, light and dark
js/logic.js           draw, settle-up and link encoding (no DOM; also loads in Node)
js/app.js             the interface
sw.js                 offline cache (network first)
test/logic.test.js    node --test suite
```

## License

MIT. See [LICENSE](LICENSE).
