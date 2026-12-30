"""Validate the proposed PR title or the actual single-parent release commit."""

import json
import os
import re
import subprocess
from pathlib import Path


TITLE = re.compile(
    r"(?:feat|fix|perf|refactor|docs|test|build|ci|chore)"
    r"(?:\([a-zA-Z0-9._/-]+\))?!?: [A-Za-z].*"
)


def validate(title):
    if re.search(r"\[(?:skip ci|ci skip|no ci|skip actions|actions skip)\]", title, re.IGNORECASE):
        raise ValueError("The release title must allow the push workflow to run")
    if (len(title) > 72 or not title.isprintable() or title != title.strip()
            or not TITLE.fullmatch(title) or re.search(r" \(#\d+\)$", title)):
        raise ValueError("Use a Conventional Commit title in English, up to 72 characters, without a PR suffix")


def check_commit(raw):
    # A shallow checkout still has the parent headers of the commit object.
    headers, _, message = raw.partition("\n\n")
    if len(re.findall(r"^parent ", headers, re.MULTILINE)) != 1:
        raise ValueError("Expected one parent on master")
    validate(message.partition("\n")[0])


if __name__ == "__main__":
    event = os.environ["GITHUB_EVENT_NAME"]
    if event == "pull_request":
        payload = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
        validate(payload["pull_request"]["title"])
    elif event == "push":
        check_commit(subprocess.check_output(["git", "cat-file", "commit", "HEAD"], text=True))
    else:
        raise SystemExit("Unexpected workflow event")
