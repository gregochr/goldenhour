import contextlib
import io
import os
import tempfile
import unittest
from unittest import mock

from load import load

send = load("send")


class SendTest(unittest.TestCase):

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        with open(os.path.join(self.dir.name, "manifest.csv"), "w") as handle:
            handle.write("x")
        self.calls = []

    def main(self, *args):
        with contextlib.redirect_stderr(io.StringIO()):
            return send.main([self.dir.name, *args], runner=lambda cmd, cwd: self.calls.append((cmd, cwd)) or 0)

    def test_default_only_prices(self):
        self.assertEqual(self.main(), 0)
        command, cwd = self.calls[0]
        self.assertIn("-DSTAR_CHECK_CONFIRM=false", command)
        self.assertTrue(os.path.isfile(os.path.join(cwd, "mvnw")))

    def test_confirm_needs_the_key_and_never_puts_it_on_the_command_line(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(self.main("--confirm"), 2)
        self.assertEqual(self.calls, [])
        with mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "sk-made-up"}):
            self.assertEqual(self.main("--confirm"), 0)
        self.assertNotIn("sk-made-up", " ".join(self.calls[0][0]))
        self.assertIn("-DSTAR_CHECK_CONFIRM=true", self.calls[0][0])

    def test_without_a_manifest_nothing_runs(self):
        os.remove(os.path.join(self.dir.name, "manifest.csv"))
        self.assertEqual(self.main(), 2)
        self.assertEqual(self.calls, [])


if __name__ == "__main__":
    unittest.main()
