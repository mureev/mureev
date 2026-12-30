# Working on mureev.com

Open [content/index.html](content/index.html) in a browser. Try `help`, then use
the arrow keys to recall a command. Reload with JavaScript off to see the static version.

[User guide](docs/user-guide.md) · [Architecture](docs/architecture.md) · [Maintainer contract](AGENTS.md)

## Checks

Use Node 24, npm and Python 3. Run from the repository root.

```sh
set -eu
npm ci
npx playwright install --only-shell chromium
python3 -BI -m unittest discover -s ci
npm test
```

On Linux, use `npx playwright install --with-deps --only-shell chromium` if system libraries are missing.

| Command | What it checks |
| --- | --- |
| `npm run lint` | ESLint on the two inline scripts, tests and tool configuration |
| `npm run format:check` | Prettier on the HTML pages, JavaScript and configuration |
| `npm run test:unit` | Pure commands in a bare VM, content parity, contrast, CSP and the page budget |
| `npm run test:coverage` | Vitest and Testing Library on both scripts, at least 70% line coverage in each |
| `npm run test:e2e` | Chromium journeys and axe on the terminal and error pages |

The scripts in `.checks/` come from the HTML on each run. Edit the HTML directly.
After a script or style change, format the file first. The unit test prints the exact
CSP content to copy into the affected page. Keep all restrictions and run the full suite again.

### Test the image

Use a free loopback port. This example removes only the container it started.

```sh
(
set -eu
image=$(docker build -q .)
container=$(docker run -d -p 127.0.0.1::80 "$image")
trap 'docker rm -f "$container" >/dev/null' EXIT
url="http://$(docker port "$container" 80)/"
curl -fsS --retry 5 --retry-connrefused "$url"
E2E_URL="$url" npm run test:e2e
)
```

Expect a text session from curl, a working terminal in the browser and the error
page on unknown paths. The suite also checks headers and cache policy.
The two PDF files are supplied at deployment. Keep them out of source control and the image.

## Release and recovery

1. An authorized publisher uses the GitHub API to publish the task branch and
   open a pull request against `master`. Without permission, hand the owner
   the branch, reviewed SHA, diff summary and test results.
   Inspect the entire diff, all image pins and the exact revision in [CI](.github/workflows/ci.yml).
   The security job compares the change against its base using Gitleaks, Trivy and Semgrep.
2. Wait for **Merge gate**. It checks all required jobs, their checkout and their run attempt.
   On failure, inspect the failed step, fix the cause and rerun all jobs together.
   Require independent review and all required approvals. Recheck the title,
   base, head and gate, then squash-merge through the API with the reviewed
   head SHA. Verify the merged tree matches the reviewed changes.
3. On `master`, check the publish job. It verifies the tested image archive and pushes
   `ghcr.io/mureev/mureev.com:sha-<short SHA>`. Only the current head updates `:master`.
   A successful upload alone does not establish which version visitors see.
4. After rollout, verify the running revision, open the home page and both PDFs,
   and check the [production workflow](.github/workflows/production.yml). It runs daily
   and on request. Check the returned HTML against the release and test a missing URL.

| Symptom | Evidence and recovery |
| --- | --- |
| Empty or static terminal | Check browser console, CSP hashes and served HTML. Inspect the first script error. Keep the static links available. |
| Unexpected 403 or 404 | Compare the requested path with image contents and nginx logs. Check file permissions and, for PDFs, the deployment mount. |
| Live check failed | Inspect the failing URL, certificate dates, headers and security.txt expiry. Report the failing check and revision to the owner. |
| Wrong revision or 5xx | Compare the checked SHA, image digest and running revision. The owner can restore the previous verified image by digest and repeat the live checks. |

For a lasting rollback, revert the faulty change through a reviewed pull request.
Rerunning an old publish job will not move the head tag back. The site has no database
migration. Preserve the CV mount and verify the saved theme still falls back to green.
See the [proposed service objectives](docs/slo.md). The certificate check fails below 21 days.
The available signals are workflow results, HTTP responses, container health and nginx logs.
Escalate persistent failures to the repository owner. Report security issues through
[security.txt](content/.well-known/security.txt).

## Release titles

Use an English imperative Conventional Commit title of at most 72 characters.
CI checks the PR event and the commit actually pushed to `master`. A title edit
alone does not refresh the original event. If the title check failed, correct it
and reopen the PR so the full workflow runs against the corrected title.

Before merging, read the current title, base, head and Merge gate
through the GitHub API. Check the wording and reject any CI skip directive even if the workflow passed.
Use the reviewed head as `sha`, the current approved title as `commit_title`,
an empty `commit_message` and `squash` as `merge_method`. Verify the resulting
commit has that subject and one parent. Use `git cliff` with [cliff.toml](cliff.toml)
over the reviewed release range for the change list.
