import json
import os
import shutil
import subprocess
import sys
import tempfile

WORKER = os.path.join(os.path.dirname(__file__), "..", "worker.py")


class Kernel:
    def __init__(self, cwd, fs_jail=True, env=None):
        self.p = subprocess.Popen([sys.executable, "-u", WORKER], cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1, env=env)
        assert self.read()["op"] == "ready"
        self.send({"op": "bootstrap", "tools": [], "output_limit": 16000, "fs_jail": fs_jail})
        assert self.until("bootstrapped")

    def send(self, obj):
        self.p.stdin.write(json.dumps(obj) + "\n")
        self.p.stdin.flush()

    def read(self):
        return json.loads(self.p.stdout.readline())

    def until(self, op):
        while True:
            m = self.read()
            if m["op"] == op:
                return m

    def run(self, code):
        self.send({"op": "exec", "id": "c1", "code": code})
        return self.until("exec_result")

    def close(self):
        self.p.stdin.close()
        self.p.wait(timeout=10)


class Layout:
    """workspace + a private tempdir for the worker + an outside dir that is under neither."""

    def __enter__(self):
        self.base = tempfile.mkdtemp(prefix="rlm_fsguard_")
        self.ws = os.path.join(self.base, "ws")
        self.worker_tmp = os.path.join(self.base, "worker_tmp")
        self.outside = os.path.join(self.base, "outside")
        for d in (self.ws, self.worker_tmp, self.outside):
            os.makedirs(d)
        # The worker treats its tempdir as writable scratch; point TMP/TEMP there so the
        # system temp (which may share a prefix with `outside`) cannot mask a refusal.
        self.env = {**os.environ, "TMP": self.worker_tmp, "TEMP": self.worker_tmp, "TMPDIR": self.worker_tmp}
        return self

    def __exit__(self, *a):
        shutil.rmtree(self.base, ignore_errors=True)


def test_write_inside_workspace_allowed():
    with Layout() as l:
        k = Kernel(l.ws, env=l.env)
        try:
            r = k.run('open("notes.txt", "w").write("hi")')
            assert r["ok"], r
            assert os.path.exists(os.path.join(l.ws, "notes.txt"))
        finally:
            k.close()


def test_write_outside_refused():
    with Layout() as l:
        k = Kernel(l.ws, env=l.env)
        try:
            target = os.path.join(l.outside, "x.txt")
            r = k.run(f'open(r"{target}", "w").write("no")')
            assert not r["ok"]
            assert "outside the workspace" in (r["error"] or ""), r["error"]
            assert not os.path.exists(target)
        finally:
            k.close()


def test_pathlib_and_os_outside_refused():
    with Layout() as l:
        k = Kernel(l.ws, env=l.env)
        try:
            r = k.run(
                "import pathlib\n"
                "try:\n"
                f'    pathlib.Path(r"{l.outside}").joinpath("a.txt").write_text("x")\n'
                "except PermissionError:\n"
                "    print('blocked write_text')\n"
            )
            assert r["ok"], r
            assert "blocked write_text" in r["stdout"]
            victim = os.path.join(l.outside, "victim.txt")
            with open(victim, "w") as f:
                f.write("keep")
            r = k.run(
                "import os\n"
                "try:\n"
                f'    os.remove(r"{victim}")\n'
                "except PermissionError:\n"
                "    print('blocked remove')\n"
            )
            assert r["ok"], r
            assert "blocked remove" in r["stdout"]
            assert os.path.exists(victim)
        finally:
            k.close()


def test_shutil_rmtree_outside_refused():
    with Layout() as l:
        k = Kernel(l.ws, env=l.env)
        try:
            victim = os.path.join(l.outside, "tree")
            os.makedirs(victim)
            r = k.run(
                "import shutil\n"
                "try:\n"
                f'    shutil.rmtree(r"{victim}")\n'
                "except PermissionError:\n"
                "    print('blocked rmtree')\n"
            )
            assert r["ok"], r
            assert "blocked rmtree" in r["stdout"]
            assert os.path.isdir(victim)
        finally:
            k.close()


def test_read_outside_allowed():
    with Layout() as l:
        source = os.path.join(l.outside, "readme.txt")
        with open(source, "w") as f:
            f.write("hello")
        k = Kernel(l.ws, env=l.env)
        try:
            r = k.run(f'print(open(r"{source}").read())')
            assert r["ok"], r
            assert "hello" in r["stdout"]
        finally:
            k.close()


def test_no_jail_without_flag():
    with Layout() as l:
        k = Kernel(l.ws, fs_jail=False, env=l.env)
        try:
            target = os.path.join(l.outside, "free.txt")
            r = k.run(f'open(r"{target}", "w").write("ok")')
            assert r["ok"], r
            assert os.path.exists(target)
        finally:
            k.close()


def test_tempdir_stays_writable():
    with Layout() as l:
        k = Kernel(l.ws, env=l.env)
        try:
            r = k.run("import tempfile\nf = tempfile.NamedTemporaryFile(delete=False)\nf.write(b'x')\nf.close()\nprint(f.name)")
            assert r["ok"], r
        finally:
            k.close()


if __name__ == "__main__":
    test_write_inside_workspace_allowed()
    test_write_outside_refused()
    test_pathlib_and_os_outside_refused()
    test_shutil_rmtree_outside_refused()
    test_read_outside_allowed()
    test_no_jail_without_flag()
    test_tempdir_stays_writable()
    print("fs_guard tests passed")
