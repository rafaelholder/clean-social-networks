# Privacy policy: Clean Social Networks

Last updated: December 1, 2026

Clean Social Networks is an independent browser extension, not affiliated with YouTube, Google or LinkedIn.

## What the extension stores

- **Preferences:** the on/off switches for each YouTube and LinkedIn feature, in `chrome.storage.sync`. If browser sync is on, the browser itself syncs these values across your devices.
- **Last popup tab:** whether the popup was last on YouTube or LinkedIn, in `chrome.storage.local`, on this device only.
- **Temporary cache:** the dislike count of each YouTube video you open, for 5 minutes, in `chrome.storage.session`. This storage lives in memory only and is cleared when the browser closes.

The extension keeps no history, reads no data from your YouTube, Google or LinkedIn account, uses no cookies and has no server of its own.

## What leaves your browser

Only when the YouTube **Dislike count** feature is on: when you open a video, that video's public identifier (the 11 characters after `watch?v=`) is sent to `https://returnyoutubedislikeapi.com`, a third-party service run by the Return YouTube Dislike project, which returns the estimated count.

The request is sent without cookies and without the address of the page it came from (referrer). As with any internet request, the service receives your IP address. How that service handles data is governed by Return YouTube Dislike's own policy.

With the feature off, nothing is sent to third parties. The LinkedIn features never send anything anywhere: they only hide parts of the page in your browser.

## What the extension does not do

- It does not sell, rent or share data with anyone beyond the request described above.
- It does not use data for advertising, user profiling or credit decisions.
- It does not collect personal, health, financial, location or authentication data.

## Contact

Attention: add a contact for the extension's maintainer here before publishing.
