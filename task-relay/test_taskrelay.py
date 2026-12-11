"""Black-box tests of the compiled TaskRelay command, with isolated queue storage."""
import concurrent.futures
import hashlib
import pathlib
import subprocess
import tempfile
import time
import unittest


HERE = pathlib.Path(__file__).resolve().parent


class TaskRelayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.classes = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.classes.cleanup)
        subprocess.run(
            ["java", "-m", "jdk.compiler/com.sun.tools.javac.Main", "-d", cls.classes.name,
             str(HERE / "TaskRelay.java")], check=True, timeout=30,
        )

    def setUp(self):
        self.session = tempfile.TemporaryDirectory()
        self.addCleanup(self.session.cleanup)
        self.command = ["java", "-cp", self.classes.name, "TaskRelay", "--store", self.session.name]

    def call(self, *args, ok=True):
        return subprocess.run(self.command + list(args), check=ok, text=True, capture_output=True, timeout=12)

    def enqueue(self, *args):
        return self.call("enqueue", *args).stdout.split("\t")[0]

    def status(self, task):
        return self.call("status", task).stdout.rstrip("\n").split("\t")

    def test_idempotency_and_hash(self):
        task = self.enqueue("hash", "hello", "--key", "sample:v1")
        self.assertEqual(task, self.enqueue("hash", "hello", "--key", "sample:v1"))
        self.assertEqual(2, self.call("enqueue", "hash", "different", "--key", "sample:v1", ok=False).returncode)
        self.call("worker", "--once")
        self.assertEqual(self.status(task)[1:], ["SUCCEEDED", "hash", "1/3", hashlib.sha256(b"hello").hexdigest()])
        self.assertEqual(len(self.call("list").stdout.splitlines()), 1)

    def test_retry_then_success_and_dead_letter(self):
        flaky = self.enqueue("flaky", "1")
        self.call("worker", "--once")
        self.assertEqual(self.status(flaky)[1], "QUEUED")
        time.sleep(.23)
        self.call("worker", "--once")
        self.assertEqual(self.status(flaky)[1:], ["SUCCEEDED", "flaky", "2/3", "Succeeded on attempt 2"])
        doomed = self.enqueue("flaky", "5", "--attempts", "1")
        self.call("worker", "--once")
        self.assertEqual(self.status(doomed)[1:], ["DEAD", "flaky", "1/1", "Simulated transient failure"])

    def test_concurrent_workers_claim_one_job_once(self):
        task = self.enqueue("delay", "500")
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            outputs = list(pool.map(lambda _: self.call("worker", "--once").stdout, range(5)))
        self.assertEqual(sum(f"CLAIMED {task}" in output for output in outputs), 1)
        self.assertEqual(self.status(task)[1:4], ["SUCCEEDED", "delay", "1/3"])

    def test_restart_recovers_killed_worker(self):
        task = self.enqueue("delay", "5000")
        worker = subprocess.Popen(self.command + ["worker", "--once", "--lease-ms", "1200"],
                                  text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            deadline = time.monotonic() + 4
            while time.monotonic() < deadline and self.status(task)[1] != "RUNNING":
                time.sleep(.02)
            self.assertEqual(self.status(task)[1:4], ["RUNNING", "delay", "1/3"])
        finally:
            worker.kill()
            worker.communicate(timeout=2)
        time.sleep(1.25)
        self.call("worker", "--once")  # Detects expiration and schedules backoff.
        self.assertEqual(self.status(task)[1:4], ["QUEUED", "delay", "1/3"])
        time.sleep(.22)
        self.call("worker", "--once", "--lease-ms", "6500")
        self.assertEqual(self.status(task)[1:4], ["SUCCEEDED", "delay", "2/3"])

    def test_expired_attempt_cannot_save_result(self):
        task = self.enqueue("delay", "400", "--attempts", "1")
        output = self.call("worker", "--once", "--lease-ms", "250").stdout
        self.assertIn("stale result was not saved", output)
        self.call("worker", "--once")
        self.assertEqual(self.status(task)[1:4], ["DEAD", "delay", "1/1"])

    def test_rejects_unknown_jobs_and_bad_arguments(self):
        for args in [("enqueue", "shell", "anything"), ("enqueue", "delay", "-1"),
                     ("enqueue", "hash", "x", "--attempts", "11"), ("list", "extra")]:
            with self.subTest(args=args):
                self.assertEqual(2, self.call(*args, ok=False).returncode)


if __name__ == "__main__":
    unittest.main(verbosity=2)
