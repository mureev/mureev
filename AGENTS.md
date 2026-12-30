# Maintaining mureev.com

Start with the [user journeys](docs/user-guide.md), [architecture](docs/architecture.md)
and [checks and release guide](GUIDE.md). The root README also appears on the owner's
GitHub profile. Keep the introduction intact.

## Before editing

- Start from the latest `master` on a task branch. Preserve other people's work.
- Propose visible changes, show both versions side by side and wait for the owner's
  choice before applying them to `content/`. This includes the error pages.
- Preserve the terminal, the eleven commands and the owner's wording. Keep the
  greeting, rocket, message of the day and GIF. No new facts, translations,
  commands, sections, timelines, “now” or work-style sections without explicit approval.
- Never edit, generate or commit the CVs. Keep deployment details private.

## Source and tests

Keep `content/index.html` self-contained, hand-written and usable over `file://`.
No build step, external CSS, scripts, fonts or runtime packages. Development
tools belong in `devDependencies`. Keep the limit of 48 KiB raw and 16 KiB gzip.
Only the owner can approve a budget change. Update the test and contract together.

Keep the marked core pure, with time and theme supplied through `ctx`. Render
command blocks through `applyBlocks`. Keep the textarea as the source of input
and the frozen `window.csh` as the only exposed API. Read the input comment
before changing keyboard behavior. Preserve CSP hashes, Trusted Types, static
fallbacks and Docker file-mode normalization.

For an approved fact change, check the greeting, links, commands, fallback,
title, description, JSON-LD, Open Graph, `llms.txt`, `index.txt`, `security.txt`,
profile introduction and preview card. Use `python3 tools/make_og.py` for the
card and `python3 tools/make_favicon.py` for the raster icons. See each script
for requirements. Keep the SVG and raster design aligned and bump icon URLs
when artwork changes.

Add unit tests for logic and browser tests for visible behavior. Use Node 24.

```sh
set -eu
npm ci
npx playwright install --only-shell chromium
python3 -BI -m unittest discover -s ci
npm test
```

Open `content/index.html` to develop. For server changes, build and run the
[image checks](GUIDE.md#test-the-image). Review the full diff and report gaps.

## Delivery

Make one local commit per owner-approved milestone after the tests pass.
Use an English imperative Conventional Commit subject up to 72 characters.
Explain every changed area in the body. The only trailer is `Co-Authored-By`
naming the agent. Keep unrelated work and private session references out.

Use the GitHub API. An authorized publisher opens a PR from a task branch.
Without authorization, hand the owner the branch, reviewed SHA, diff summary
and test results. Require independent review, required approvals and a passing
Merge gate on the exact revision. Recheck title, base and head before squash
merge with the reviewed SHA. Verify the merged tree and live site after rollout.
Never push to master, tag, amend or rewrite history.
