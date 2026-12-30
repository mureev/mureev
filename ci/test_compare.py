"""Regression cases for the site scanner adapter."""

import json
import tempfile
import unittest
from pathlib import Path

import compare


class SiteScan(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.tree = self.root / "tree"
        (self.tree / "test").mkdir(parents=True)
        (self.tree / "content").mkdir()
        self.page = self.tree / "content/index.html"
        self.page.write_text(
            '<!-- <script>comment</script> --><script type="application/ld+json">{}</script>'
            '<script>boot()</script><script type="module">start()</script>'
        )
        self.unit = self.tree / "test/unit.test.js"
        self.unit.write_text(r"const pattern = /<!--[\s\S]*?-->/g; tail();")
        packages = {f"node_modules/{name}": {"version": "1", "dev": True} for name in ("app", "child")}
        (self.tree / "package-lock.json").write_text(json.dumps({"packages": packages}))

    def test_requires_both_scripts_and_test_tail(self):
        compare.prepare(self.tree, self.root)
        paths = ["content/index.html.0.js", "content/index.html.1.js", "test/unit.test.js"]
        self.assertEqual(
            [(self.tree / p).read_text() for p in paths],
            ["boot()", "start()", r"const pattern = /\x3c!--[\s\S]*?-->/g; tail();"],
        )
        report = {"paths": {"scanned": paths}, "errors": [], "results": []}
        self.assertEqual(compare.code(report, self.tree)[1], 3)
        for missing in paths:
            report["paths"]["scanned"] = sorted(set(paths) - {missing})
            with self.assertRaises(ValueError):
                compare.code(report, self.tree)

    def test_unclosed_script(self):
        self.page.write_text("<script>boot()</script><script>start()")
        with self.assertRaises(ValueError):
            compare.prepare(self.tree, self.root)

    def test_dev_lock_requires_transitive_package(self):
        packages = [{"Name": name, "Version": "1"} for name in ("app", "child")]
        report = {"Results": [{"Target": "package-lock.json", "Packages": packages}]}
        self.assertEqual(compare.inventory(report, self.tree)[1], 2)
        packages.pop()
        with self.assertRaises(ValueError):
            compare.inventory(report, self.tree)
