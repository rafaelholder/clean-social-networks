# Clean Social Networks

A browser extension that takes the noise out of YouTube and LinkedIn.

On YouTube, the recommendations on Home are replaced by a search bar, and the side menu with your subscriptions stays. Shorts play in the regular player. Dislike counts are back. On LinkedIn, the news module, the games, the Premium upsells and the side ads are gone, and the feed is what is left.

Every change has its own switch, so you keep only what you want.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-1B2A41)
![Brave | Chrome | Edge](https://img.shields.io/badge/Brave%20%7C%20Chrome%20%7C%20Edge-supported-1F6F6B)
![License: MIT](https://img.shields.io/badge/license-MIT-3E5C76)

> Independent project, not affiliated with YouTube, Google or LinkedIn.

## Features

### YouTube

| Switch | What it does |
|---|---|
| Search-only Home | On Home, the recommendations feed is replaced by the search bar, centered in the content area, with the cursor already in it. The top bar and the side menu (Home, Subscriptions, You, History and the rest) stay, so navigation works as usual. Search results and every other page look normal. |
| No topic chips on Home | Hides the "All, Gaming, Music..." bar above the Home feed. Useful with "Search-only Home" off. |
| No Shorts on Home | Hides Shorts shelves and Shorts cards on Home. Works on its own, even with "Shorts as regular videos" off. |
| Shorts as regular videos | Any `youtube.com/shorts/<id>` opens as `youtube.com/watch?v=<id>`, with seek bar, speed and full screen. Shorts shelves, tabs, filter chips and side menu shortcuts are hidden everywhere. |
| Dislike count | Shows the number of dislikes next to the dislike button, with data from [Return YouTube Dislike](https://returnyoutubedislike.com). Hover it for the exact number. |

### LinkedIn

| Switch | What disappears |
|---|---|
| LinkedIn News | The trending topics module in the right column. |
| Today's games | The games modules (Zip, Patches, Mini Sudoku, Tango and others), in the feed and on My Network. |
| Premium upsell | Premium trial cards in the side columns and the Premium carousels on My Network. |
| Ads in the side columns | Cards labeled "Promoted" or "Ad", including image ads served in an `iframe`. Sponsored posts inside the feed are left alone. |
| Premium link in the top bar | The "Try Premium" / "Reactivate Premium" link. |
| For Business menu | The For Business menu in the top bar. |

On a LinkedIn page, the popup shows what was found and hidden on the current tab. LinkedIn is matched in both Portuguese and English.

## Install

The extension is not in a store yet. To install it from source:

1. Download this repository (Code > Download ZIP, then extract it) or clone it.
2. Open the extensions page: `brave://extensions`, `chrome://extensions` or `edge://extensions`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and pick the folder that contains `manifest.json`.
5. Pin the icon to the toolbar and open the popup to choose your switches.

## How it works

Both sites are single-page apps: they change content without reloading, and LinkedIn ships hashed CSS class names that change between releases. The extension is built around that.

- **No class names for LinkedIn.** Each module is found by the text of its title (or, for the Premium carousels, by the Premium badge icon). The script then walks up to the smallest card that also holds the module's typical content and marks it. Feed posts, text boxes and messaging are never touched.
- **Hide, never remove.** Marked elements get `display: none` from the extension's stylesheet. Nothing is removed from the DOM, so the sites' own React code keeps working, and turning a switch off brings everything back instantly.
- **Watching the SPA.** A `MutationObserver` (batched, so scrolling stays smooth) and YouTube's `yt-navigate-*` events repeat the checks whenever the page changes.
- **Shorts redirect before load.** A `declarativeNetRequest` rule rewrites `/shorts/<id>` to `/watch?v=<id>` for direct visits; inside the site, clicks on Shorts links are intercepted before YouTube handles them.
- **Search-only Home in CSS.** On Home, the script sets one attribute on `<html>`; the stylesheet hides the feed and moves the top bar's search box to the middle of the content area. The script measures the side menu (narrow or docked) so the box stays centered in the space to its right.
- **One network request, kept small.** The dislike count is fetched by the service worker, not the page: it validates the video ID, calls the API without cookies or referrer, keeps only the numbers, caches them for 5 minutes and hands them back as plain text.

| Path | Role |
|---|---|
| `manifest.json` | Manifest V3 |
| `background.js` | Service worker: Shorts redirect ruleset and dislike lookups |
| `youtube/` | YouTube content script and stylesheet |
| `linkedin/` | LinkedIn content script and stylesheet |
| `rules/` | Shorts redirect rule |
| `popup.*` | Popup with the YouTube and LinkedIn tabs |
| `tests/` | Automated tests (not part of the extension package) |

## Tests

The automated suite runs with Node's built-in test runner and [jsdom](https://github.com/jsdom/jsdom), on every push through GitHub Actions. To run it locally (Node 22 or later):

```sh
npm ci
npm test
```

| File | What it covers |
|---|---|
| `tests/background.test.js` | Shorts redirect rule; dislike lookups: right URL, no cookies or referrer, cache, invalid IDs and foreign senders refused, switch off sends nothing, malformed answers rejected |
| `tests/youtube.test.js` | Shorts clicks and redirects, search-only Home, chip bar and Shorts on Home, dislike count on the visible button and as plain text |
| `tests/linkedin.test.js` | Feed and My Network blocks hidden, feed posts and top bar items that should stay untouched, switches, popup counts, content loaded later |
| `tests/popup.test.js` | Tabs, switches and LinkedIn status lines |
| `tests/security.test.js` | Exact permissions, no remote code or `eval`, no HTML injection sinks, no inline script, the only network request, no secrets or emoji in the repo, switch keys in sync |

The fake pages in the tests mirror YouTube's and LinkedIn's real markup, with synthetic names and texts.

## Privacy

The extension has no server and collects nothing. Your switches are stored by the browser. The only data that leaves your browser is the public ID of the YouTube video you open, sent to `returnyoutubedislikeapi.com` while "Dislike count" is on, to fetch the count. Turn that switch off and nothing is sent. Full policy: [PRIVACY.md](PRIVACY.md).

## Permissions

| Permission | Why |
|---|---|
| `storage` | Saves your switches and a 5-minute cache of dislike counts. |
| `declarativeNetRequest` | Redirects Shorts to the regular player before the page loads. |
| `www.youtube.com` | Runs the YouTube features. |
| `returnyoutubedislikeapi.com` | Fetches the dislike count. |
| `www.linkedin.com` (content script) | Runs the LinkedIn features. |

## Limitations

- YouTube and LinkedIn change their pages from time to time, and a hidden element can come back until the matching rule is updated. Issues and pull requests are welcome.
- The dislike number is an estimate from Return YouTube Dislike (YouTube stopped publishing it in 2021).
- Mobile sites are not covered.

## License

MIT. See [LICENSE](LICENSE).
