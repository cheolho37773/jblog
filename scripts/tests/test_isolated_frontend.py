"""scripts/e2e/isolated-frontend.sh 검증 (M3-E, M5-06c #103).

스크립트를 임시 폴더의 같은 구조(scripts/e2e/)로 복사해 돌린다. 개발자의 실제 frontend/ 와 .env 파일은 건드리지 않는다.
Next 는 가짜 실행 파일이 대신하며, 실행된 폴더에서 보이는 .env* 이름을 파일에 남긴다.
"""
import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT_SOURCE = REPO_ROOT / "scripts" / "e2e" / "isolated-frontend.sh"
ENV_FILES = (".env", ".env.local", ".env.production", ".env.production.local", ".env.example")
NAMES = ("fullstack", "e2e-prod", "e2e-components", "verify")
MARKER = "leak-marker-5c1e"
USAGE_EXIT = 2

FAKE_NEXT = r"""
const fs = require('node:fs');
const seen = fs.readdirSync(process.cwd()).filter((name) => name.startsWith('.env'));
fs.writeFileSync('next-calls.json', JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), seen }));
"""


class IsolatedFrontendTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.root)
        self.script = self.root / "scripts" / "e2e" / "isolated-frontend.sh"
        self.script.parent.mkdir(parents=True)
        shutil.copy2(SCRIPT_SOURCE, self.script)
        self.frontend = self.root / "frontend"
        (self.frontend / "src").mkdir(parents=True)
        (self.frontend / "src" / "page.tsx").write_text("page", encoding="utf-8")
        for name in ENV_FILES:
            (self.frontend / name).write_text(f"A={MARKER}\n", encoding="utf-8")
        for built in (".next", ".next-components", "test-results", "playwright-report"):
            (self.frontend / built).mkdir()
            (self.frontend / built / "old.txt").write_text("old", encoding="utf-8")
        fake_next = self.frontend / "node_modules" / "next" / "dist" / "bin" / "next"
        fake_next.parent.mkdir(parents=True)
        fake_next.write_text(FAKE_NEXT, encoding="utf-8")

    def run_script(self, *args):
        return subprocess.run(
            ["bash", str(self.script), *args], capture_output=True, text=True, env=dict(os.environ)
        )

    def copy_of(self, name):
        return self.root / f".{name}-frontend"

    def test_prepare_copies_source_without_env_files_or_old_builds(self):
        for name in NAMES:
            with self.subTest(name=name):
                result = self.run_script("prepare", name)
                self.assertEqual(result.returncode, 0, result.stderr)
                copied = sorted(path.name for path in self.copy_of(name).iterdir())
                self.assertEqual(copied, ["node_modules", "src"])
                self.assertEqual((self.copy_of(name) / "src" / "page.tsx").read_text(encoding="utf-8"), "page")

    def test_build_runs_next_where_no_env_file_exists(self):
        for name in NAMES:
            with self.subTest(name=name):
                result = self.run_script("build", name)
                self.assertEqual(result.returncode, 0, result.stderr)
                call = json.loads((self.copy_of(name) / "next-calls.json").read_text(encoding="utf-8"))
                self.assertEqual(call["args"], ["build"])
                self.assertEqual(call["cwd"], str(self.copy_of(name)))
                self.assertEqual(call["seen"], [])

    def test_developer_files_are_untouched_and_never_printed(self):
        result = self.run_script("build", "verify")
        self.run_script("clean", "verify")
        self.assertNotIn(MARKER, result.stdout + result.stderr)
        for name in ENV_FILES:
            self.assertEqual((self.frontend / name).read_text(encoding="utf-8"), f"A={MARKER}\n")
        self.assertTrue((self.frontend / "node_modules" / "next" / "dist" / "bin" / "next").exists())
        self.assertTrue((self.frontend / ".next" / "old.txt").exists())

    def test_prepare_replaces_previous_copy(self):
        self.run_script("prepare", "verify")
        (self.copy_of("verify") / "stale.txt").write_text("stale", encoding="utf-8")
        self.run_script("prepare", "verify")
        self.assertFalse((self.copy_of("verify") / "stale.txt").exists())

    def test_clean_removes_only_the_named_copy(self):
        self.run_script("prepare", "e2e-prod")
        self.run_script("prepare", "e2e-components")
        self.assertEqual(self.run_script("clean", "e2e-prod").returncode, 0)
        self.assertFalse(self.copy_of("e2e-prod").exists())
        self.assertTrue(self.copy_of("e2e-components").exists())

    def test_unknown_or_missing_arguments_are_rejected_without_side_effects(self):
        for args in ((), ("prepare",), ("clean",), ("prepare", "other"), ("clean", "../frontend"), ("drop", "verify")):
            with self.subTest(args=args):
                before = sorted(path.name for path in self.root.iterdir())
                self.assertEqual(self.run_script(*args).returncode, USAGE_EXIT)
                self.assertEqual(sorted(path.name for path in self.root.iterdir()), before)
        self.assertTrue(self.frontend.exists())


class BuildCommandsUseIsolatedCopyTest(unittest.TestCase):
    """검증용 프론트 빌드가 frontend/ 에서 바로 돌도록 되돌아가지 않게 막는다."""

    def test_playwright_servers_do_not_build_in_frontend(self):
        config = (REPO_ROOT / "frontend" / "playwright.config.ts").read_text(encoding="utf-8")
        self.assertNotIn("pnpm build", config)
        self.assertNotIn("standalone/frontend", config)

    def test_specs_do_not_read_leftover_builds_in_frontend(self):
        """frontend/.next 를 보면 개발 중 남은 옛 빌드로 통과할 수 있다. 위치는 build-output.ts 한 곳에만 둔다."""
        e2e = REPO_ROOT / "frontend" / "e2e"
        offenders = [
            str(path.relative_to(e2e))
            for path in e2e.rglob("*.ts")
            # 시각 비교의 기준 이미지 폴더도 이름이 .spec.ts로 끝난다.
            if path.is_file()
            and path.name != "build-output.ts"
            and re.search(r"['\"`]\.next(-components)?(/|['\"`])", path.read_text(encoding="utf-8"))
        ]
        self.assertEqual(offenders, [])

    def test_build_verify_does_not_build_frontend_through_turbo(self):
        scripts = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]
        self.assertNotIn("turbo", scripts["build:verify"])


if __name__ == "__main__":
    unittest.main()
