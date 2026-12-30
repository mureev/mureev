"""Check scanner coverage and compare findings without printing source or secrets."""

import json
import sys
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path


class Scripts(HTMLParser):
    """Export inline JS separately, without executing the candidate."""

    def __init__(self):
        super().__init__()
        self.kind = None
        self.blocks = []

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            args = dict(attrs)
            if "src" in args or len(args) != len(attrs):
                raise ValueError("unexpected script attributes")
            self.kind = (args.get("type") or "").strip().lower()

    def handle_data(self, data):
        if self.kind == "application/ld+json":
            json.loads(data)
        elif self.kind is not None and data.strip():
            self.blocks.append(data)

    def handle_endtag(self, tag):
        if tag == "script":
            self.kind = None


def packages(tree):
    lock = json.loads((tree / "package-lock.json").read_text())
    pins = set()
    for path, info in lock["packages"].items():
        if path:
            _, sep, name = path.rpartition("node_modules/")
            if not sep or not name or info.get("name", name) != name:
                raise ValueError("unexpected npm package")
            pins.add((name, info["version"]))
    if not pins:
        raise ValueError("empty npm lock")
    return pins


def prepare(tree, destination):
    packages(tree)
    lock = "package-lock.json"
    (destination / lock).write_bytes((tree / lock).read_bytes())
    for page in tree.rglob("*.html"):
        scripts = Scripts()
        scripts.feed(page.read_text())
        scripts.close()
        if scripts.kind is not None or (page == tree / "content/index.html" and not scripts.blocks):
            raise ValueError("incomplete script extraction")
        for index, block in enumerate(scripts.blocks):
            with page.with_name(f"{page.name}.{index}.js").open("x") as target:
                target.write(block)

    # Semgrep reads a literal HTML comment opener in these regexes as
    # comment syntax. Escape the same character in the scan copy only.
    unit = tree / "test/unit.test.js"
    source = unit.read_text()
    for literal in (
        r"/<!--[\s\S]*?-->/g",
        r"/<!--[\s\S]*?-->|<(script|style)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi",
    ):
        source = source.replace(literal, literal.replace("<", r"\x3c", 1))
    unit.write_text(source)


def inventory(report, tree):
    (target,) = report["Results"]
    scanned = {(p["Name"], p["Version"]) for p in target["Packages"]}
    if Path(target["Target"]).name != "package-lock.json" or scanned != packages(tree):
        raise ValueError("incomplete dependency scan")
    findings = Counter(
        (item["PkgName"], item["VulnerabilityID"], item["Severity"])
        for item in target.get("Vulnerabilities", [])
        if item["Severity"] in ("HIGH", "CRITICAL")
    )
    return findings, len(scanned)


def code(report, tree):
    required = {
        str(f.relative_to(tree))
        for f in tree.rglob("*")
        if f.suffix in {".js", ".py", ".mjs", ".cjs"} and f.stat().st_size
    }
    required.update(
        str(f.relative_to(tree))
        for f in (tree / ".github").rglob("*")
        if f.suffix in {".yaml", ".yml"} and f.is_file()
    )
    scanned = {p.removeprefix("/src/").removeprefix("./") for p in report["paths"]["scanned"]}
    if report["errors"] or not required or not required <= scanned:
        raise ValueError("incomplete source scan")
    # Community builds can redact extra.lines to a constant. Compare the matched bytes.
    findings = Counter()
    for item in report["results"]:
        path = item["path"].removeprefix("/src/").removeprefix("./")
        if path not in required or item["extra"]["severity"] != "ERROR":
            raise ValueError("unexpected source finding")
        data = (tree / path).read_bytes()
        start, end = item["start"]["offset"], item["end"]["offset"]
        if not 0 <= start < end <= len(data):
            raise ValueError("invalid match range")
        findings[item["check_id"], path, data[start:end]] += 1
    return findings, len(scanned)


def secrets(report, _tree=None):
    if not isinstance(report, list):
        raise TypeError("invalid secret report")
    return Counter((item["RuleID"], item["File"]) for item in report), "tree"


def compare(directory):
    added = 0
    for name, parse in (("Gitleaks", secrets), ("Trivy", inventory), ("Semgrep", code)):
        old, new = (
            parse(json.loads((directory / f"{side}-{name}.json").read_text()), directory.parent / side)
            for side in ("base", "merge")
        )
        delta = sum((new[0] - old[0]).values())
        print(f"- {name} existing {sum(old[0].values())}, introduced {delta}, scanned {old[1]} → {new[1]}")
        added += delta
    history, _ = secrets(json.loads((directory / "history.json").read_text()))
    print(f"- Gitleaks history matches {sum(history.values())}")
    return added + sum(history.values())


if __name__ == "__main__":
    try:
        if sys.argv[1] == "prepare":
            prepare(Path(sys.argv[2]), Path(sys.argv[3]))
        elif sys.argv[1] == "compare":
            sys.exit(1 if compare(Path(sys.argv[2])) else 0)
        else:
            sys.exit("Unknown scanner command")
    except (KeyError, TypeError, ValueError, OSError):
        sys.exit("Incomplete scanner input or report")
