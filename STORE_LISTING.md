# Chrome Web Store listing draft: Clean Social Networks

Copy each block into the matching field of the Chrome Web Store Developer Dashboard. The package to upload is `dist/clean-social-networks-1.0.0.zip` (built locally, not committed).

## Store listing tab

**Name:** Clean Social Networks

**Summary** (from the manifest, max 132 characters):
Declutters YouTube and LinkedIn: search-only YouTube Home, Shorts as regular videos, dislike counts, no LinkedIn news or upsells.

**Description:**

Clean Social Networks removes distractions from YouTube and LinkedIn. Every feature has its own switch in the popup, and changes apply instantly.

YouTube
- Search-only Home: the recommendations on Home are replaced by a search bar, while the side menu with your subscriptions stays.
- No topic chips and no Shorts on Home: hides the "All, Gaming, Music..." bar and the Shorts shelves on Home, each with its own switch.
- Shorts as regular videos: Shorts open in the normal player, and Shorts shelves, tabs and shortcuts are hidden.
- Dislike count: shows the estimated number of dislikes next to the dislike button, using data from the Return YouTube Dislike project.

LinkedIn
- Hides the LinkedIn News module and the games modules.
- Hides Premium upsell cards and carousels.
- Hides ads in the side columns.
- Hides the "Try Premium" link and the "For Business" menu in the top bar.

Privacy: the extension has no server and collects no personal data. When "Dislike count" is on, the ID of the YouTube video you open is sent to returnyoutubedislikeapi.com to fetch the count; turn the switch off to send nothing.

Clean Social Networks is an independent project and is not affiliated with YouTube, Google or LinkedIn.

**Category:** Productivity (alternative: Social & Communication)

**Language:** English

**Graphic assets** (the dashboard marks which are mandatory):
- Store icon 128x128: `icons/icon128.png`
- Screenshots, 1280x800 or 640x400: at least one. Suggested: the popup on each tab, YouTube's search-only Home, and the LinkedIn feed without the side modules.
- Small promo tile 440x280.

## Privacy practices tab

**Single purpose:**
Remove distracting and promotional elements from YouTube and LinkedIn pages, and restore features such as dislike counts, with one switch per change.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `storage` | Saves the user's switches (storage.sync), the last popup tab (storage.local) and a 5-minute cache of dislike counts (storage.session). |
| `declarativeNetRequest` | Redirects YouTube /shorts/<id> addresses to /watch?v=<id> before the page loads, so Shorts open in the regular player. No request content is read. |
| Host permission `https://www.youtube.com/*` | Runs the content script that applies the YouTube features, and is required for the Shorts redirect rule. |
| Host permission `https://returnyoutubedislikeapi.com/*` | Fetches the dislike count for the video being watched, only while the "Dislike count" switch is on. |
| Content script on `https://www.linkedin.com/*` | Hides LinkedIn modules chosen by the user. Reads only the page text needed to find them and sends nothing anywhere. |

**Remote code:** No. All code ships in the package; the only network request returns JSON numbers.

**Data usage:** check "Website content" only if the reviewer form asks about the YouTube video ID (it is the video's public identifier, sent to a third party for the advertised feature). Certify that data is not sold, not used for unrelated purposes, and not used for creditworthiness.

**Privacy policy URL:** the public address where `PRIVACY.md` is published.

## Attention: before submitting

- **Developer account.** Register at the Chrome Web Store Developer Dashboard with a Google account; there is a one-time registration fee. Sign-up and payment are yours.
- **Privacy policy.** Publish `PRIVACY.md` at a public URL and fill in the contact line in it.
- **Dislike default and disclosure.** See the README section "Publishing on the Chrome Web Store": dislikes are on by default and the popup has no notice. A reviewer may ask for an in-extension notice.
- **Return YouTube Dislike terms.** Check attribution and rate limits in the project's API documentation.
- **Single purpose.** Two sites in one extension is fine as long as the purpose is one ("declutter social networks"). If a reviewer objects, splitting into two extensions is the fallback.
- **Edge Add-ons.** The same zip can be submitted at Microsoft Partner Center (Edge Add-ons) with a separate free account.
