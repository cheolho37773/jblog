"""scripts/test-db/test-db.mjs 검증 (M3-F ③). 실제 DB 없이 주소 결정·한 키 읽기·안전장치·잠금을 확인한다.

스크립트를 임시 폴더의 같은 구조(scripts/test-db/)로 복사해 돌린다. 그러면 잠금 폴더(.test-db-lock)가
임시 폴더 안에 생겨 실제 저장소의 잠금과 섞이지 않는다. Prisma CLI 는 임시 backend/ 의 가짜 실행 파일이
대신하며, 받은 환경·표준 입력·인자를 파일에 남긴다. 접속 URL 의 비밀번호는 테스트용 더미다.
"""
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT_SOURCE = REPO_ROOT / "scripts" / "test-db" / "test-db.mjs"
NODE = shutil.which("node") or "node"

DUMMY_PW = "dummy-pw-9f3a"


def make_url(host, database, scheme="postgresql", user="tester", query="", port=5432):
    """접속 URL 을 조각으로 조립한다(리터럴 접속 문자열을 소스에 두지 않는다)."""
    return f"{scheme}://{user}:{DUMMY_PW}@{host}:{port}/{database}{query}"


SAFE_URL = make_url("localhost", "jblog_test", query="?schema=public")
OTHER_KEY_VALUE = "other-key-value-77c1"
OWNER_PID = "4242"
OTHER_PID = "999999"
FAILURE_EXIT = 1

# 가짜 prisma: 호출 기록(인자·표준 입력·받은 환경 키)을 calls.jsonl 에 남기고, fail 파일이 있으면 URL 을 출력하며 실패한다.
FAKE_PRISMA = r"""
const fs = require('node:fs');
const path = require('node:path');
const stdin = fs.readFileSync(0, 'utf8');
const record = { args: process.argv.slice(2), stdin, envKeys: Object.keys(process.env).sort(), env: process.env };
fs.appendFileSync(path.join(__dirname, 'calls.jsonl'), JSON.stringify(record) + '\n');
if (fs.existsSync(path.join(__dirname, 'fail'))) {
  process.stderr.write('connect failed: ' + process.env.DATABASE_URL + '\n');
  process.exit(1);
}
"""


class TestDbHarness(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="jblog-testdb-")).resolve()  # 심볼릭 링크 없는 실제 경로
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        script_dir = self.tmp / "scripts" / "test-db"
        script_dir.mkdir(parents=True)
        self.script = script_dir / "test-db.mjs"
        shutil.copy(SCRIPT_SOURCE, self.script)
        self.prisma_dir = self.tmp / "backend" / "node_modules" / "prisma" / "build"
        self.prisma_dir.mkdir(parents=True)
        (self.tmp / "backend" / "package.json").write_text("{}")
        (self.prisma_dir / "index.js").write_text(FAKE_PRISMA)
        (self.tmp / "backend" / "node_modules" / "prisma" / "package.json").write_text(
            '{"name":"prisma","version":"0.0.0","main":"build/index.js"}'
        )
        self.env_file = self.tmp / "backend" / ".env"
        self.lock_dir = self.tmp / ".test-db-lock"

    def run_cli(self, *args, shell_url=None, extra_env=None):
        env = {"PATH": os.environ.get("PATH", "")}
        if shell_url is not None:
            env["TEST_DATABASE_URL"] = shell_url
        env.update(extra_env or {})
        return subprocess.run(
            [NODE, str(self.script), *args], env=env, capture_output=True, text=True, timeout=60
        )

    def calls(self):
        log = self.prisma_dir / "calls.jsonl"
        if not log.exists():
            return []
        return [json.loads(line) for line in log.read_text().splitlines()]

    def write_env_file(self, *lines):
        self.env_file.write_text("\n".join(lines) + "\n")

    def assertNoSecrets(self, completed):
        combined = completed.stdout + completed.stderr
        self.assertNotIn(DUMMY_PW, combined)
        self.assertNotIn(OTHER_KEY_VALUE, combined)


class ResolveUrlTest(TestDbHarness):
    def test_셸_환경변수가_있으면_그것을_쓴다(self):
        self.write_env_file(f"TEST_DATABASE_URL={make_url('localhost', 'file_test', user='file')}")

        result = self.run_cli("url", shell_url=SAFE_URL)

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), SAFE_URL)

    def test_셸_값이_없으면_env_파일의_그_키_한_줄만_읽는다(self):
        self.write_env_file(
            f"OTHER_ENTRY={OTHER_KEY_VALUE}",
            f"TEST_DATABASE_URL={SAFE_URL}",
            f"DATABASE_URL={make_url('localhost', 'jblog', user='dev')}",
        )

        result = self.run_cli("url")

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), SAFE_URL)
        # url 명령은 확인된 주소를 출력하는 것이 목적이다. 다른 키의 값은 나오면 안 된다.
        self.assertNotIn(OTHER_KEY_VALUE, result.stdout + result.stderr)

    def test_따옴표와_export_접두어를_처리한다(self):
        self.write_env_file(f'export TEST_DATABASE_URL="{SAFE_URL}"')

        result = self.run_cli("url")

        self.assertEqual(result.stdout.strip(), SAFE_URL)

    def test_비슷한_이름의_키는_읽지_않는다(self):
        self.write_env_file(f"X_TEST_DATABASE_URL={SAFE_URL}", f"TEST_DATABASE_URL_OLD={SAFE_URL}")

        result = self.run_cli("url")

        self.assertEqual(result.returncode, FAILURE_EXIT)

    def test_주소가_어디에도_없으면_안내와_함께_실패하고_값은_출력하지_않는다(self):
        self.write_env_file(f"OTHER_ENTRY={OTHER_KEY_VALUE}")

        result = self.run_cli("prepare", "--owner-pid", OWNER_PID)

        self.assertEqual(result.returncode, FAILURE_EXIT)
        self.assertIn("TEST_DATABASE_URL", result.stderr)
        self.assertIn("createdb", result.stderr)
        self.assertNoSecrets(result)
        self.assertFalse(self.lock_dir.exists())
        self.assertEqual(self.calls(), [])

    def test_env_파일이_없어도_안내와_함께_실패한다(self):
        result = self.run_cli("url")

        self.assertEqual(result.returncode, FAILURE_EXIT)
        self.assertIn("createdb", result.stderr)


class SafetyGuardTest(TestDbHarness):
    UNSAFE = [
        ("DB 이름이 _test 로 끝나지 않음", make_url("localhost", "jblog")),
        ("DB 이름에 _test 가 중간에만 있음", make_url("localhost", "jblog_test_x")),
        ("원격 호스트", make_url("db.example.com", "jblog_test")),
        ("사설 IP 호스트", make_url("192.168.0.5", "jblog_test")),
        ("다른 스키마", make_url("localhost", "jblog_test", query="?schema=other")),
        ("postgres 가 아닌 프로토콜", make_url("localhost", "jblog_test", scheme="mysql", port=3306)),
        ("URL 이 아님", f"not a url {DUMMY_PW}"),
    ]

    def test_안전하지_않은_주소는_아무것도_바꾸기_전에_실패한다(self):
        for name, url in self.UNSAFE:
            with self.subTest(name):
                result = self.run_cli("prepare", "--owner-pid", OWNER_PID, shell_url=url)

                self.assertEqual(result.returncode, FAILURE_EXIT)
                self.assertNoSecrets(result)
                self.assertFalse(self.lock_dir.exists())
                self.assertEqual(self.calls(), [])

    # Codex r1: pg-connection-string 은 쿼리의 host 를 실제 접속 호스트로 쓴다. 쿼리는 schema=public 만 허용한다.
    FORBIDDEN_QUERIES = [
        "host=remote.invalid",
        "hostaddr=203.0.113.9",
        "port=6543",
        "options=-c%20search_path%3Dpublic",
        "sslmode=disable",
        "sslmode=require",
        "application_name=x",
        "schema=public&host=remote.invalid",
        "host=remote.invalid&schema=public",
        "unknown=1",
    ]

    def test_schema_public_외의_쿼리_매개변수는_변경_전에_거부한다(self):
        for query in self.FORBIDDEN_QUERIES:
            with self.subTest(query):
                url = make_url("localhost", "jblog_test", query=f"?{query}")

                result = self.run_cli("prepare", "--owner-pid", OWNER_PID, shell_url=url)

                self.assertEqual(result.returncode, FAILURE_EXIT)
                self.assertNoSecrets(result)
                self.assertNotIn("remote.invalid", result.stdout)
                self.assertFalse(self.lock_dir.exists())
                self.assertEqual(self.calls(), [])

    def test_쿼리_host_가_있는_주소는_url_명령도_거부한다(self):
        url = make_url("localhost", "jblog_test", query="?host=remote.invalid")

        result = self.run_cli("url", shell_url=url)

        self.assertEqual(result.returncode, FAILURE_EXIT)
        self.assertEqual(result.stdout, "")

    def test_schema_public_만_있는_쿼리는_허용한다(self):
        url = make_url("localhost", "jblog_test", query="?schema=public")

        result = self.run_cli("url", shell_url=url)

        self.assertEqual(result.returncode, 0, result.stderr)

    def test_쿼리가_없는_주소도_허용한다(self):
        result = self.run_cli("url", shell_url=make_url("localhost", "jblog_test"))

        self.assertEqual(result.returncode, 0, result.stderr)

    def test_안전하지_않은_주소는_url_명령도_거부한다(self):
        for name, url in self.UNSAFE:
            with self.subTest(name):
                result = self.run_cli("url", shell_url=url)

                self.assertEqual(result.returncode, FAILURE_EXIT)
                self.assertEqual(result.stdout, "")

    def test_루프백_호스트_표기는_모두_허용한다(self):
        for host in ("localhost", "127.0.0.1", "[::1]"):
            with self.subTest(host):
                url = make_url(host, "jblog_test")
                result = self.run_cli("url", shell_url=url)

                self.assertEqual(result.returncode, 0, result.stderr)

    def test_env_파일의_주소도_같은_안전장치를_거친다(self):
        self.write_env_file(f"TEST_DATABASE_URL={make_url('localhost', 'jblog')}")

        result = self.run_cli("prepare", "--owner-pid", OWNER_PID)

        self.assertEqual(result.returncode, FAILURE_EXIT)
        self.assertFalse(self.lock_dir.exists())
        self.assertEqual(self.calls(), [])


class PrepareTest(TestDbHarness):
    def test_성공하면_스키마를_다시_만들고_migrate_deploy_를_하며_잠금을_쥔다(self):
        result = self.run_cli("prepare", "--owner-pid", OWNER_PID, shell_url=SAFE_URL)

        self.assertEqual(result.returncode, 0, result.stderr)
        calls = self.calls()
        self.assertEqual([call["args"][:2] for call in calls], [["db", "execute"], ["migrate", "deploy"]])
        self.assertIn("DROP SCHEMA IF EXISTS public CASCADE", calls[0]["stdin"])
        self.assertIn("CREATE SCHEMA public", calls[0]["stdin"])
        self.assertEqual((self.lock_dir / "pid").read_text(), OWNER_PID)

    def test_Prisma_자식_프로세스에는_필요한_환경만_들어가고_다른_키는_들어가지_않는다(self):
        self.write_env_file(f"OTHER_ENTRY={OTHER_KEY_VALUE}", f"TEST_DATABASE_URL={SAFE_URL}")

        result = self.run_cli(
            "prepare", "--owner-pid", OWNER_PID, extra_env={"SHELL_ONLY_VALUE": OTHER_KEY_VALUE}
        )

        self.assertEqual(result.returncode, 0, result.stderr)
        for call in self.calls():
            self.assertEqual(
                # macOS 가 프로세스에 붙이는 __CF_* 는 우리가 넘긴 값이 아니다.
                {key for key in call["envKeys"] if key != "PATH" and not key.startswith("__CF")},
                {"DATABASE_URL", "JBLOG_SKIP_ENV_FILE", "CHECKPOINT_DISABLE", "PRISMA_HIDE_UPDATE_MESSAGE"},
            )
            self.assertEqual(call["env"]["DATABASE_URL"], SAFE_URL)
            self.assertEqual(call["env"]["JBLOG_SKIP_ENV_FILE"], "1")
            self.assertNotIn(OTHER_KEY_VALUE, json.dumps(call))

    def test_Prisma_가_실패하면_잠금을_놓고_오류_메시지에서_비밀번호를_가린다(self):
        (self.prisma_dir / "fail").write_text("")

        result = self.run_cli("prepare", "--owner-pid", OWNER_PID, shell_url=SAFE_URL)

        self.assertEqual(result.returncode, FAILURE_EXIT)
        self.assertNoSecrets(result)
        self.assertIn("[redacted]", result.stderr)
        self.assertFalse(self.lock_dir.exists())


class LockTest(TestDbHarness):
    def make_foreign_lock(self):
        self.lock_dir.mkdir()
        (self.lock_dir / "pid").write_text(OTHER_PID)

    def test_잠금이_있으면_두_번째_실행은_기존_잠금과_자원을_건드리지_않고_실패한다(self):
        self.make_foreign_lock()

        result = self.run_cli("prepare", "--owner-pid", OWNER_PID, shell_url=SAFE_URL)

        self.assertEqual(result.returncode, FAILURE_EXIT)
        self.assertIn(OTHER_PID, result.stderr)
        self.assertIn(".test-db-lock", result.stderr)
        self.assertNoSecrets(result)
        self.assertEqual((self.lock_dir / "pid").read_text(), OTHER_PID)
        self.assertEqual(self.calls(), [])

    def test_같은_소유자가_다시_prepare_해도_잠금이_남아_있으면_실패한다(self):
        first = self.run_cli("prepare", "--owner-pid", OWNER_PID, shell_url=SAFE_URL)
        second = self.run_cli("prepare", "--owner-pid", OWNER_PID, shell_url=SAFE_URL)

        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertEqual(second.returncode, FAILURE_EXIT)
        self.assertEqual(len(self.calls()), 2)  # 두 번째 시도는 Prisma 를 부르지 않았다

    def test_release_는_소유_PID_가_같을_때만_잠금을_지운다(self):
        self.make_foreign_lock()

        wrong = self.run_cli("release", "--owner-pid", OWNER_PID)
        self.assertEqual(wrong.returncode, 0)
        self.assertTrue(self.lock_dir.exists())

        right = self.run_cli("release", "--owner-pid", OTHER_PID)
        self.assertEqual(right.returncode, 0)
        self.assertFalse(self.lock_dir.exists())

    def test_release_후에는_다시_prepare_할_수_있다(self):
        self.run_cli("prepare", "--owner-pid", OWNER_PID, shell_url=SAFE_URL)
        self.run_cli("release", "--owner-pid", OWNER_PID)

        again = self.run_cli("prepare", "--owner-pid", OTHER_PID, shell_url=SAFE_URL)

        self.assertEqual(again.returncode, 0, again.stderr)

    def test_owner_pid_가_없거나_숫자가_아니면_실패한다(self):
        for args in (("prepare",), ("prepare", "--owner-pid", "abc"), ("release",)):
            with self.subTest(args):
                result = self.run_cli(*args, shell_url=SAFE_URL)

                self.assertEqual(result.returncode, FAILURE_EXIT)
                self.assertFalse(self.lock_dir.exists())

    def test_알_수_없는_명령은_실패한다(self):
        result = self.run_cli("explode", shell_url=SAFE_URL)

        self.assertEqual(result.returncode, FAILURE_EXIT)


if __name__ == "__main__":
    unittest.main()
