#!/usr/bin/env python3
"""Run a heavy build command while holding a per-machine lock, so only one runs at a time.

    python3 -I scripts/with-build-lock.py [--max-wait SECONDS] CMD [ARGS...]

Every session and worktree of one user shares ~/.cache/goldenhour/build.lock (directory override:
GOLDENHOUR_BUILD_LOCK_DIR). It is an fcntl.flock, which the kernel frees when its holders die, so
there is no stale lock to clean up. CMD inherits the lock's file descriptor: if this wrapper is
killed outright, the orphaned build goes on holding the lock. Once CMD itself exits the wrapper
unlocks explicitly, so a daemon CMD left behind does not keep it.

Exit status: CMD's own (128+n if signal n killed it); 75 = CMD was NOT run because the machine was
busy (retry in a new call; neither a pass nor a fail); 126/127 = CMD could not be started;
2 = usage. If the lock itself cannot be used, CMD runs unlocked: a lock must never block a build.

Standard library only, Python 3.9 or later. See docs/engineering/reference/dev-and-testing.md.
"""

import errno
import fcntl
import os
import signal
import subprocess
import sys
import time

HELD_VAR = "GOLDENHOUR_BUILD_LOCK_HELD"
DIR_VAR = "GOLDENHOUR_BUILD_LOCK_DIR"
DEFAULT_MAX_WAIT = 90.0
NOTE_EVERY = 60.0
POLL = 0.25
EXIT_USAGE = 2
EXIT_BUSY = 75
FORWARDED = (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)
USAGE = "usage: with-build-lock.py [--max-wait SECONDS] CMD [ARGS...]"


def say(message):
    """Print to stderr; a closed stderr must not stop a build."""
    try:
        print("with-build-lock: " + message, file=sys.stderr, flush=True)
    except (OSError, ValueError):
        pass


def parse(argv):
    """Split argv into (max_wait, command). Options are only read before the command."""
    max_wait = DEFAULT_MAX_WAIT
    args = list(argv)
    while args and args[0].startswith("-"):
        option = args.pop(0)
        if option == "--":
            break
        if option in ("-h", "--help"):
            print(USAGE)
            sys.exit(0)
        name, joined, value = option.partition("=")
        if name != "--max-wait" or not (joined or args):
            say(USAGE)
            sys.exit(EXIT_USAGE)
        if not joined:
            value = args.pop(0)
        if not value.isdigit():
            say("--max-wait takes a whole number of seconds, not %r" % value)
            sys.exit(EXIT_USAGE)
        max_wait = float(value)
    if not args:
        say(USAGE)
        sys.exit(EXIT_USAGE)
    return max_wait, args


def lock_path():
    """The lock file, creating its directory. Raises OSError when that is impossible."""
    directory = os.environ.get(DIR_VAR) or os.path.expanduser("~/.cache/goldenhour")
    if directory.startswith("~"):
        raise OSError("no home directory")
    os.makedirs(directory, exist_ok=True)
    return os.path.join(directory, "build.lock")


def holder(fd):
    """What the current holder wrote about itself. For the message only, never for ownership."""
    try:
        os.lseek(fd, 0, os.SEEK_SET)
        text = os.read(fd, 1000).decode("utf-8", "replace")
    except OSError:
        text = ""
    return " ".join(text.split()) or "unknown"


def record_holder(fd, command):
    """Write who holds the lock. Called only after acquiring it; failure does not matter."""
    try:
        cwd = os.getcwd()
    except OSError:
        cwd = "?"
    line = "pid %d, since %s, in %s, running %s\n" % (
        os.getpid(), time.strftime("%H:%M:%S"), cwd, " ".join(command[:2]))
    try:
        os.ftruncate(fd, 0)
        os.lseek(fd, 0, os.SEEK_SET)
        os.write(fd, line.encode("utf-8", "replace"))
    except OSError:
        pass


def acquire(max_wait):
    """Return the locked descriptor, or None to run unlocked. Exits 75 if it stays busy."""
    fd = None
    try:
        path = lock_path()
        # No O_TRUNC: a waiter must not wipe the holder's details.
        fd = os.open(path, os.O_RDWR | os.O_CREAT, 0o600)
        start = time.monotonic()
        next_note = start
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError as error:
                if error.errno not in (errno.EWOULDBLOCK, errno.EAGAIN):
                    raise
            now = time.monotonic()
            waited = now - start
            if waited >= max_wait:
                say("another heavy build holds the lock (%s)" % holder(fd))
                say("exit 75: NOT RUN, machine busy after waiting %ds. Retry in a new call; "
                    "this is neither a pass nor a fail." % waited)
                sys.exit(EXIT_BUSY)
            if now >= next_note:
                say("waiting for the build lock, %ds so far (held by %s)" % (waited, holder(fd)))
                next_note = now + NOTE_EVERY
            time.sleep(min(POLL, max_wait - waited))
    except OSError as error:
        say("warning: cannot use the build lock (%s); running without it" % error)
        if fd is not None:
            os.close(fd)
        return None
    if next_note > start:
        say("got the build lock after waiting %ds" % (time.monotonic() - start))
    return fd


def run(command, fd):
    """Run the command, forwarding signals to it, and return this process's exit status."""
    env = dict(os.environ)
    if fd is not None:
        env[HELD_VAR] = "1"
    child = None
    pending = []

    def forward(signum, _frame):
        if child is None:
            pending.append(signum)
        else:
            child.send_signal(signum)

    for signum in FORWARDED:
        # An ignored signal (nohup, a shell's background job) stays ignored, for CMD too.
        if signal.getsignal(signum) != signal.SIG_IGN:
            signal.signal(signum, forward)

    # Same process group on purpose: whatever kills the group takes the build with it.
    try:
        child = subprocess.Popen(command, env=env, pass_fds=() if fd is None else (fd,))
    except OSError as error:
        say("cannot run %s: %s" % (command[0], error.strerror or error))
        return 127 if error.errno == errno.ENOENT else 126
    for signum in pending:
        child.send_signal(signum)
    code = child.wait()
    return 128 - code if code < 0 else code


def main(argv):
    """Parse, take the lock unless a parent already holds it, run, and release."""
    max_wait, command = parse(argv)
    # Until the command starts there is nothing to protect: let a signal simply end the wait.
    if signal.getsignal(signal.SIGINT) == signal.default_int_handler:
        signal.signal(signal.SIGINT, signal.SIG_DFL)
    fd = None if os.environ.get(HELD_VAR) == "1" else acquire(max_wait)
    if fd is not None:
        record_holder(fd, command)
    try:
        return run(command, fd)
    finally:
        if fd is not None:
            # Explicit, because a process CMD left behind may still have the descriptor open.
            fcntl.flock(fd, fcntl.LOCK_UN)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
