<!-- last_reviewed: 2026-12-30 -->

### Hey, I'm Constantine.

A human being 😉 leading engineering teams at Renmoney.

I believe in good people, curiosity & hard work.

Have a good day!

--  
Constantine Mureev  
[mureev.com](https://mureev.com/)

---

## [mureev.com](https://mureev.com)

My personal site. It's a terminal — not a page in a terminal costume, a
login session. Type `help`. You were going to anyway.

```
constantine@mureev.com:~$ whoami
constantine
uid=2009(constantine) gid=42(engineering) groups=fintech,payments,mobile,teams,coffee
```

Open `content/index.html` in a browser. No build, no runtime dependencies.

[How it works · Tests · Releases](GUIDE.md)

<details>
<summary>Project details</summary>

### Purpose

A personal site and a working terminal in one HTML file.

### Consumers & Dependencies

Browsers get the interactive page. Command-line clients get [plain text](content/index.txt).
The [nginx image](Dockerfile) serves both. The CVs are mounted separately.

### Run locally

Open [index.html](content/index.html) from a checkout. For the [test suite](GUIDE.md#checks), use Node 24 and run `npm ci`, `npx playwright install chromium`, then `npm test`.

### Main flows

- F1. Visitors can open a contact or either CV directly, even with JavaScript off.
- F2. Type a command or activate `help` to see the response in the terminal.
- F3. Follow the home link on the 404 or 50x page to return to the site.

[User guide](docs/user-guide.md) · [Architecture](docs/architecture.md) · [Maintainer contract](AGENTS.md)

### Operations

[Server configuration](conf/default.conf) · [Release and recovery](GUIDE.md#release-and-recovery) · [Live checks](.github/workflows/production.yml)

</details>

### License

Code — the `csh` engine, tests, tools, nginx and Docker config — is
[MIT](LICENSE). The personal content — biography and site copy, the CVs the
site links to, `og.png` and the favicon artwork — is © Constantine Mureev,
all rights reserved.

GNU Terry Pratchett.
