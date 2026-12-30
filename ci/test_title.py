"""Title and history tests for the release job."""

import unittest

from title import check_commit, validate


class ReleaseTitle(unittest.TestCase):
    def test_allowed(self):
        for kind in ("feat", "fix", "perf", "refactor", "docs", "test", "build", "ci", "chore"):
            validate(f"{kind}: check the release")
        validate("feat(ui)!: change the prompt")
        validate("build: Bump nginx")
        validate("ci: " + "x" * 68)

    def test_rejected(self):
        for title in ("ci: " + "x" * 69, "other: update", "fix: ", "fix(): update", "feat: change\nbody",
                      "ci: update (#42)", " docs: update", "fix: change ", "ci: \tupdate", "fix: исправить"):
            with self.subTest(title=title), self.assertRaises(ValueError):
                validate(title)

    def test_release_cannot_skip_workflows(self):
        for marker in ("skip ci", "CI SKIP", "no ci", "Skip Actions", "actions skip"):
            with self.subTest(marker=marker), self.assertRaises(ValueError):
                validate(f"ci: update workflow [{marker}]")

    def test_commit_headers(self):
        check_commit("tree a\nparent b\n\nfix: repair links\n\nparent in body")
        for raw in ("tree a\n\nfix: repair", "tree a\nparent b\nparent c\n\nfix: repair",
                    "tree a\nparent b\n\nUnreviewed subject"):
            with self.assertRaises(ValueError):
                check_commit(raw)
