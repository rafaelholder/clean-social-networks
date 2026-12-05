# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems.

Report them privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. Include what you found, the steps to reproduce it, and the browser and extension version you used.

You will get an answer as soon as possible. Once a fix is ready, the report can be made public with credit to you, if you want.

## Supported versions

Only the latest version on the `main` branch receives fixes.

## Scope

In scope:
- The extension's code in this repository (content scripts, service worker, popup, redirect rules).
- How it handles the one external request it makes (the dislike count from `returnyoutubedislikeapi.com`).

Out of scope:
- Vulnerabilities in YouTube, LinkedIn or Return YouTube Dislike themselves. Report those to their owners.

## How the extension limits risk

- No remote code: everything that runs ships in the package.
- No server of its own and no data collection. See [PRIVACY.md](PRIVACY.md).
- The only external request sends a validated video ID, without cookies or referrer, and only numbers from the answer are used, written to the page as plain text.
- Nothing is injected as HTML; page elements are only hidden with CSS.
