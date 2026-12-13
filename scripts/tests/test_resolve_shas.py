"""CI 판정 모드(scripts/ci/resolve-shas.sh의 `mode=`) 테스트 (작업 MD1-08, Issue #188).

기준: docs/work/MD1/tasks/MD1-08.md 의 "판정 모드".
  release: ① PR의 base 브랜치가 main ② 태그 push ③ main push.  그 밖은 task.
스크립트는 임시 git 저장소에서 실행하고(원격 ref origin/dev 포함), 이 저장소의 git 상태는 건드리지 않는다.
"""
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT = REPO_ROOT / "scripts" / "ci" / "resolve-shas.sh"
TIMEOUT_SECONDS = 30

MODE_TASK = "task"
MODE_RELEASE = "release"
DEV = "dev"
MAIN = "main"
TASK_BRANCH = "feat/MD1-08-ci-deploy"
RELEASE_TAG = "v0.1.0"


class ResolveShasModeTest(unittest.TestCase):
    def setUp(self):
        self.workdir = Path(tempfile.mkdtemp(prefix="jblog-resolve-"))
        self.addCleanup(shutil.rmtree, self.workdir, ignore_errors=True)
        self.git_env = {
            **os.environ,
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_AUTHOR_NAME": "Test Dummy",
            "GIT_AUTHOR_EMAIL": "dummy@example.invalid",
            "GIT_COMMITTER_NAME": "Test Dummy",
            "GIT_COMMITTER_EMAIL": "dummy@example.invalid",
        }
        self.git("init", "-q", "-b", MAIN)
        (self.workdir / "README.md").write_text("dummy\n", encoding="utf-8")
        self.git("add", "README.md")
        self.git("commit", "-q", "--no-verify", "-m", "base")
        self.base_sha = self.git("rev-parse", "HEAD")
        # push 판정의 merge-base 계산이 쓰는 원격 추적 ref
        self.git("update-ref", f"refs/remotes/origin/{DEV}", self.base_sha)

    def git(self, *args) -> str:
        result = subprocess.run(
            ["git", *args], cwd=self.workdir, env=self.git_env,
            capture_output=True, text=True, timeout=TIMEOUT_SECONDS, check=True,
        )
        return result.stdout.strip()

    def resolve(self, **inputs) -> dict:
        output_file = self.workdir.parent / f"{self.workdir.name}.output"
        summary_file = self.workdir.parent / f"{self.workdir.name}.summary"
        self.addCleanup(output_file.unlink, missing_ok=True)
        self.addCleanup(summary_file.unlink, missing_ok=True)
        env = {k: v for k, v in self.git_env.items() if k not in {
            "EVENT_NAME", "PR_HEAD_SHA", "PR_BASE_SHA", "PR_HEAD_REF", "PR_BASE_REF",
            "PUSH_REF_NAME", "PUSH_REF",
        }}
        env.update(inputs)
        env["GITHUB_OUTPUT"] = str(output_file)
        env["GITHUB_STEP_SUMMARY"] = str(summary_file)
        result = subprocess.run(
            ["bash", str(SCRIPT), "--summary"], cwd=self.workdir, env=env,
            capture_output=True, text=True, timeout=TIMEOUT_SECONDS,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return dict(
            line.split("=", 1) for line in output_file.read_text(encoding="utf-8").splitlines() if "=" in line
        )

    def pull_request(self, base_ref: str, head_ref: str = TASK_BRANCH) -> dict:
        return self.resolve(
            EVENT_NAME="pull_request", PR_HEAD_SHA=self.base_sha, PR_BASE_SHA=self.base_sha,
            PR_HEAD_REF=head_ref, PR_BASE_REF=base_ref,
        )

    def push(self, ref_name: str, ref: str) -> dict:
        return self.resolve(EVENT_NAME="push", PUSH_REF_NAME=ref_name, PUSH_REF=ref)

    def test_dev_대상_PR은_task_모드(self):
        self.assertEqual(self.pull_request(DEV)["mode"], MODE_TASK)

    def test_main_대상_PR은_release_모드(self):
        self.assertEqual(self.pull_request(MAIN, head_ref=DEV)["mode"], MODE_RELEASE)

    def test_작업_브랜치_push는_task_모드(self):
        self.assertEqual(self.push(TASK_BRANCH, f"refs/heads/{TASK_BRANCH}")["mode"], MODE_TASK)

    def test_main_push는_release_모드(self):
        self.assertEqual(self.push(MAIN, f"refs/heads/{MAIN}")["mode"], MODE_RELEASE)

    def test_태그_push는_release_모드(self):
        self.assertEqual(self.push(RELEASE_TAG, f"refs/tags/{RELEASE_TAG}")["mode"], MODE_RELEASE)

    def test_기존_출력_head_base_checked_branch는_그대로(self):
        outputs = self.pull_request(DEV)
        self.assertEqual(outputs["head"], self.base_sha)
        self.assertEqual(outputs["base"], self.base_sha)
        self.assertEqual(outputs["branch"], TASK_BRANCH)


if __name__ == "__main__":
    unittest.main()
