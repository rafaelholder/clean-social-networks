# Clean Social Networks

A Manifest V3 browser extension for Brave, Chrome and Edge that declutters YouTube and LinkedIn. It is an independent project, not affiliated with YouTube, Google or LinkedIn.

The popup has one tab per site, with one switch per feature. Preferences are stored in `chrome.storage.sync` and apply right away.

## YouTube tab

| Feature | What it does |
|---|---|
| Shorts as regular videos | Any `youtube.com/shorts/<id>` opens as `youtube.com/watch?v=<id>`, in the regular player (seek bar, speed, full screen). Hides Shorts shelves and shortcuts on Home, Subscriptions, search, channels and the side menu |
| Search-only Home | YouTube always opens on Home, and Home shows only the search bar, centered on an empty page, with the cursor already in it. No feed, side menu, logo or top bar buttons. After a search, results and every other page look normal; the logo brings you back to the search bar |
| Dislike count | Shows the number of dislikes next to the dislike button on the video page, using data from [Return YouTube Dislike](https://returnyoutubedislike.com) |

To get the regular Home feed back, turn off "Search-only Home". Subscriptions stays reachable from the side menu on any page other than Home, or at `youtube.com/feed/subscriptions`.

> **Privacy.** With "Dislike count" on, the ID of each video you open is sent to the third-party service `returnyoutubedislikeapi.com`. Only the ID is sent (no cookies, no referrer, no account data). The number shown is that service's estimate, not official YouTube data. Turn the switch off to send nothing. Details in [PRIVACY.md](PRIVACY.md).

## LinkedIn tab

| Block | What disappears |
|---|---|
| LinkedIn News | The right-column module with trending topics and its "Show more" link |
| Today's games | The module with Zip, Patches, Mini Sudoku, Tango and the other games, in the feed and on My Network ("Relaxe com um joguinho") |
| Premium upsell | The Premium trial or reactivation card in the side columns, with its headline (for example "Get about 14x more connections with Premium", "Stand out to recruiters..."), and the "Premium" carousels on My Network ("People hiring for your role", "People interested in services like yours") |
| Ads in the side columns | Cards labeled "Promoted" or "Ad", including image ads served inside an `iframe`. Sponsored posts inside the feed are not affected |
| Premium link in the top bar | The "Try Premium" / "Reactivate Premium" link next to For Business |
| For Business menu | The For Business menu in the top bar |

On a LinkedIn page, each switch shows what was found on the current tab ("Hidden on this page (1)", "Not found on this page").

LinkedIn is matched in both Portuguese and English, since the module titles are LinkedIn's own UI text.

## Loading it unpacked

1. Open the extensions page:
   - Brave: `brave://extensions`
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
2. Turn on **Developer mode** (top right in Brave and Chrome; side bar in Edge).
3. Click **Load unpacked** and pick this folder (the repository root, the one with `manifest.json`).
4. Pin the icon to the toolbar (puzzle icon, then the pin).

After editing a file, click the reload button on the extension's card and reload the YouTube or LinkedIn tab.

## Testing

**YouTube**
1. Type `youtube.com` in the address bar: only the search bar shows, centered, with the cursor in it.
2. Search for something: the results page looks normal. Click the logo: back to the search bar alone, without a reload.
3. Paste a `youtube.com/shorts/<id>` address: it should open as `watch?v=<id>` in the regular player.
4. Search for something with Shorts: no Shorts shelf and no "Shorts" filter chip; the Shorts shortcut is gone from the side menu; the "Shorts" tab is gone from channel pages.
5. Open any video: within a second or two, a number appears next to the dislike button. Hover it to see the exact number and the source.

**LinkedIn**
1. Open `https://www.linkedin.com/feed/` (signed in) and reload.
2. LinkedIn News, Today's games, the Premium card and its headline, side ads ("Promoted", "Ad"), and the top bar's Premium link and For Business menu should be gone.
3. Open the popup: it opens on the LinkedIn tab and shows what was hidden.

**Both:** turn each switch off and check that the original behavior comes back. If something fails, open DevTools (F12) > Console and look for errors from `content.js`; service worker errors are under the extension's card in `brave://extensions` ("service worker" link).

## How it works

| Part | File | How |
|---|---|---|
| YouTube Shorts on direct load | `rules/youtube-shorts.json` | `declarativeNetRequest` rule that redirects `/shorts/<id>` to `/watch?v=<id>` before the page loads |
| YouTube search-only Home | `youtube/content.js` + `youtube/content.css` | The script sets `data-csn-yt-page-home` on `<html>` while the page is Home (on load, on `yt-navigate-start` toward Home, and on `yt-navigate-finish`) and focuses the search field once per visit. The CSS then hides the feed (`ytd-page-manager`), the side menus, and everything in the top bar but the search box, and stretches the top bar over the page with the box in the middle |
| YouTube in-site navigation (SPA) | `youtube/content.js` | Intercepts clicks on Shorts links before YouTube does; on `yt-navigate-start` and `yt-navigate-finish`, checks the address and fixes it with `location.replace` (Back is never trapped) |
| YouTube Shorts shelves and tabs | `youtube/content.css` + `youtube/content.js` | CSS on YouTube's component names (`ytd-reel-shelf-renderer`, `ytd-rich-shelf-renderer[is-shorts]` and others), plus text-based marking for what can only be recognized that way ("Shorts" chips and tabs) |
| YouTube dislikes | `background.js` + `youtube/content.js` | The content script asks the service worker; the worker validates the ID (11 characters), calls `https://returnyoutubedislikeapi.com/votes?videoId=<id>` without cookies or referrer, caches the result for 5 minutes in `chrome.storage.session` and returns only the numbers. The page shows them with `textContent` |
| LinkedIn blocks | `linkedin/content.js` + `linkedin/content.css` | Finds each module by its title text, walks up to the smallest card that also holds the module's typical content, and marks it with `data-csn-li`; CSS hides marked cards. A `MutationObserver` repeats the search as the feed changes. Ads served in an `iframe` are recognized by the frame's attributes. In the top bar, only the Premium link and the For Business menu are matched (by their text); feed posts, text boxes and messaging are never touched |
| Switches | `popup.*` + `background.js` | `chrome.storage.sync` (keys `yt_*` and `li_*`); the service worker turns the YouTube Shorts ruleset on and off with `updateEnabledRulesets` |

Nothing is removed from either site's DOM: hidden parts get `display: none`.

## Files

| File | Role |
|---|---|
| `manifest.json` | Manifest V3 |
| `background.js` | Service worker: YouTube Shorts redirect ruleset and dislike lookups |
| `youtube/content.js`, `youtube/content.css` | YouTube features |
| `linkedin/content.js`, `linkedin/content.css` | LinkedIn features |
| `rules/` | YouTube Shorts redirect rule |
| `popup.html`, `popup.css`, `popup.js` | Popup with the YouTube and LinkedIn tabs (also used as the options page) |
| `icons/` | 16, 32, 48 and 128 px icons |

## Publishing on the Chrome Web Store

Brave has no store of its own and installs from the Chrome Web Store. Edge has its own store (Edge Add-ons), which accepts the same package.

**Name and branding.** "Clean Social Networks" names no platform; the icon uses no YouTube or LinkedIn logo, colors or shapes. The description says the extension is not affiliated with either.

**Permission justifications** (the store form asks for one per permission):

| Permission | Justification |
|---|---|
| `storage` | Saves the switches (`storage.sync`), the last popup tab (`storage.local`) and the 5-minute dislike cache (`storage.session`) |
| `declarativeNetRequest` | Redirects YouTube `/shorts/<id>` to `/watch?v=<id>` before the page loads, without reading request contents |
| Host `https://www.youtube.com/*` | Runs the YouTube content script and allows the redirect above, which requires host access |
| Host `https://returnyoutubedislikeapi.com/*` | Fetches the dislike count for the open video |
| Content script on `https://www.linkedin.com/*` | Hides the LinkedIn modules listed above; reads nothing beyond the page text needed to find them and sends nothing anywhere |

**Data use** (store Privacy tab): the extension sends the video ID to a third party for the advertised feature, and does not sell it or use it for anything else. This requires a privacy policy at a public URL; the text is in [PRIVACY.md](PRIVACY.md).

**Package:** zip only `manifest.json`, `background.js`, `popup.html`, `popup.css`, `popup.js`, `youtube/`, `linkedin/`, `rules/` and `icons/` (not this README, the privacy policy, or the `_metadata` folder the browser creates).

Attention (decisions for you before publishing):
- **Return YouTube Dislike API terms.** The API is public, but the project asks for attribution and rate-limits third-party use. Check the current terms in the project's documentation before publishing. Attribution currently appears only in the hover text of the number.
- **In-extension disclosure.** The popup no longer says that the video ID goes to Return YouTube Dislike (removed at your request). For personal use this is fine. A store reviewer may ask for a visible notice inside the extension in addition to the privacy policy; if so, it can come back as one line under the "Dislike count" switch.
- **Dislike count on by default.** For the store, it is easier to defend if it starts off, so users turn it on knowing the ID goes to a third party. To change it, make the `yt_dislikes` default `false` in `background.js`, `popup.js` and `youtube/content.js`.
- **Privacy policy URL.** It must be published at an address of yours (for example your site or GitHub) before submitting, with a contact.
- **Developer account.** The Chrome Web Store charges a one-time registration fee; signing up and paying is up to you.

## Limitations

- Both sites change their internal names from time to time. If a YouTube Shorts shelf comes back, inspect it (F12) and add the component name to `youtube/content.css`. If a LinkedIn module comes back with a new title, add the new text (lower case, no accents) to the matching `titles` list in `linkedin/content.js`.
- The dislike number is Return YouTube Dislike's estimate (YouTube stopped publishing it in 2021). Very new videos may show 0.
- Mobile sites (`m.youtube.com`) are not covered.
- Search-only Home relies on YouTube's top bar layout (`ytd-masthead` with `#start`, `#center` and `#end`). If YouTube redesigns it, the box may no longer be centered until `youtube/content.css` is adjusted.
- LinkedIn ads in an `iframe` are recognized by the frame's attributes (address, title, class). An ad frame with none of the usual markers would stay.

## License

MIT. See [LICENSE](LICENSE).
