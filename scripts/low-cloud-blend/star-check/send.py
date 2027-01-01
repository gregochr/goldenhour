#!/usr/bin/env python3
"""Rewrite, price and (with --confirm) send the star check, through the Java replay harness.

Usage: python3 -I send.py run            rewrites every message, checks the gate, prints the estimate
       python3 -I send.py run --confirm  the same, then sends (needs ANTHROPIC_API_KEY in the shell)
       python3 -I send.py run --fake     the same with made-up replies: nothing is sent or billed
The key is read from the environment by Java; it is never put on a command line.
"""
import argparse
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.abspath(os.path.join(HERE, "..", "..", "..", "backend"))


def command(run_dir, confirm, fake, extra=()):
    return ["./mvnw", "test", "-q", "-Pprompt-regression", "-Dtest=StarCheckSendTest",
            f"-DSTAR_CHECK_DIR={os.path.abspath(run_dir)}", f"-DSTAR_CHECK_CONFIRM={str(confirm).lower()}",
            f"-DSTAR_CHECK_FAKE={str(fake).lower()}", *extra]


def main(argv=None, runner=subprocess.call):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("run_dir")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--confirm", action="store_true", help="send, after printing the estimate")
    mode.add_argument("--fake", action="store_true", help="made-up replies, nothing sent")
    parser.add_argument("--mvn-arg", action="append", default=[], help="extra Maven argument (repeatable)")
    args = parser.parse_args(argv)
    if not os.path.isfile(os.path.join(args.run_dir, "manifest.csv")):
        print(f"error: {args.run_dir} has no manifest.csv; run select.py first", file=sys.stderr)
        return 2
    if args.confirm and not os.environ.get("ANTHROPIC_API_KEY"):
        print("error: export ANTHROPIC_API_KEY in this shell first", file=sys.stderr)
        return 2
    return runner(command(args.run_dir, args.confirm, args.fake, args.mvn_arg), cwd=BACKEND)


if __name__ == "__main__":
    sys.exit(main())
