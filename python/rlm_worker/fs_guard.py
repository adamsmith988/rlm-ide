"""Keeps REPL cell writes inside the workspace on platforms without a filesystem jail.

On Linux, bubblewrap already makes the system read-only and the project folder the only
writable place. Windows (and Linux without bwrap) has no such jail: tool approvals are the
primary guard, but a cell can bypass them with plain Python (`open("C:/...", "w")`,
`os.remove`, `shutil.rmtree`, `pathlib` writes). This guard interposes on those entry
points while a cell runs and refuses anything that would modify a path outside the
workspace root, with a message that tells the model to use the fs tools (which show the
user a diff / ask for approval) instead.

Reads anywhere are still allowed: looking at files outside the project is harmless and
often useful. Temp files Python itself needs (os.gettempdir) stay writable so libraries
that cache or stage keep working.
"""

from __future__ import annotations

import os
import pathlib
import sys
import tempfile
from typing import Any, Callable, List, Optional, Set

REAL_OPEN = open  # captured at import, before install() replaces the builtin

# os.open bits that create or change a file. A read (O_RDONLY, usually 0) is left alone.
_OS_WRITE_FLAGS = 0
for _flag in ("O_WRONLY", "O_RDWR", "O_APPEND", "O_CREAT", "O_TRUNC"):
    _OS_WRITE_FLAGS |= getattr(os, _flag, 0)


def _writing_mode(mode: str) -> bool:
    return any(c in mode for c in "wax+")


def _norm(path: str) -> str:
    try:
        return os.path.normcase(os.path.realpath(path))
    except (OSError, ValueError, TypeError):
        return os.path.normcase(os.path.abspath(str(path)))


class FsGuard:
    """Installed around each cell by the kernel (see worker.py `Kernel.execute`)."""

    def __init__(self, root: str, read_only: bool = False) -> None:
        self.root = _norm(root)
        self.temp = _norm(tempfile.gettempdir())
        # Ask / Plan / Multitask coordinator: nothing in the project may change from a cell, and no process may start.
        self.read_only = read_only
        # Paths the host approved for this cell via an fs tool; edits through tools are
        # reviewed already, so the write-back through plain open() must not re-fail.
        self.allowed: Set[str] = set()

    # ---- policy ---------------------------------------------------------------

    def _writable(self, path: str) -> bool:
        p = _norm(path)
        if self.read_only:
            inside = p == self.root or p.startswith(self.root + os.sep)
            # The temp directory itself is what NamedTemporaryFile passes to open(); the file lands inside it.
            in_temp = p == self.temp or p.startswith(self.temp + os.sep)
            return (in_temp and not inside) or p in self.allowed
        return p == self.root or p.startswith(self.root + os.sep) or p == self.temp or p.startswith(self.temp + os.sep) or p in self.allowed

    def _check(self, verb: str, path: Any, what: str) -> Optional[str]:
        if not isinstance(path, (str, os.PathLike)):
            return None
        try:
            s = os.fspath(path)
        except TypeError:
            return None
        if isinstance(s, bytes):
            s = s.decode(os.fsencoding, "replace")
        if self._writable(s):
            return None
        if self.read_only:
            return (
                f"not permitted: {verb} {what} ({os.path.basename(str(s))}). This mode is read-only: cells cannot change files. "
                "Read and search with the tools; to change the project the user switches to Agent mode, and a Multitask coordinator delegates with spawn_agents."
            )
        rel = os.path.relpath(_norm(s), self.root)
        # Unlike the RewriteGuard (which settles buffered writes at unpredictable close
        # times and must re-report them after the fact), every refusal here raises at the
        # call site, so a cell that catches the PermissionError has handled it.
        return (
            f"not permitted: {verb} {what} outside the workspace ({os.path.basename(str(s))}; resolves to {rel}). "
            "Cells may only modify the project. Use the fs tools (fs.write_file / fs.edit_file) so the change "
            "appears as a reviewable diff, or ask the user to run this step themselves."
        )

    # ---- interposed builtins --------------------------------------------------

    def open(self, file: Any, mode: str = "r", buffering: int = -1, encoding: Any = None, errors: Any = None, newline: Any = None, closefd: bool = True, opener: Any = None) -> Any:
        # closefd=False and a custom opener used to skip the check, so a cell could write anyway.
        if _writing_mode(mode):
            refusal = self._check("open", file, f"mode '{mode}'")
            if refusal:
                raise PermissionError(refusal)
        return REAL_OPEN(file, mode, buffering, encoding, errors, newline, closefd, opener)

    def wrap_open(self, inner: Callable[..., Any]) -> Callable[..., Any]:
        """Composes the permission check around another guarded open (the RewriteGuard's),
        so the cell-level `open` enforces both rules: workspace-only writes, then the
        rewrite-analysing buffer."""
        guard = self

        def checked_open(file: Any, mode: str = "r", *args: Any, **kwargs: Any) -> Any:
            if any(c in mode for c in "wax+"):
                refusal = guard._check("open", file, f"mode '{mode}'")
                if refusal:
                    raise PermissionError(refusal)
            return inner(file, mode, *args, **kwargs)

        return checked_open

    # ---- install / uninstall --------------------------------------------------

    def install(self) -> None:
        guard = self

        def g_open(*args: Any, **kwargs: Any) -> Any:
            return guard.open(*args, **kwargs)

        builtins_mod = sys.modules["builtins"]
        self._orig_open = getattr(builtins_mod, "open")
        builtins_mod.open = g_open  # type: ignore[assignment]

        # io.open is bound at import and does not follow a later change to builtins.open.
        import io

        self._io = io
        self._orig_io_open = io.open
        io.open = g_open  # type: ignore[assignment]

        self._orig_os_open = os.open

        def g_os_open(path: Any, flags: int, *args: Any, **kwargs: Any) -> Any:
            if flags & _OS_WRITE_FLAGS:
                refusal = guard._check("os.open", path, "write")
                if refusal:
                    raise PermissionError(refusal)
            return self._orig_os_open(path, flags, *args, **kwargs)

        os.open = g_os_open  # type: ignore[assignment]

        # os-level mutations of paths.
        self._os_fns: List[str] = [
            "remove", "unlink", "rmdir", "removedirs", "mkdir", "makedirs", "rename", "replace", "truncate", "link", "symlink",
        ]
        self._orig_os: dict = {}

        def wrap_os(name: str, arity: int) -> Callable[..., Any]:
            orig = getattr(os, name)

            def checked(*args: Any, **kwargs: Any) -> Any:
                for a in args[:arity]:
                    refusal = guard._check(name, a, "path")
                    if refusal:
                        raise PermissionError(refusal)
                return orig(*args, **kwargs)

            return checked

        for name in self._os_fns:
            orig = getattr(os, name, None)
            if orig is None:
                continue
            self._orig_os[name] = orig
            setattr(os, name, wrap_os(name, 1))

        # pathlib writes (write_text / write_bytes / unlink / rename / replace).
        self._orig_path_write_text = pathlib.Path.write_text
        self._orig_path_write_bytes = pathlib.Path.write_bytes
        self._orig_path_unlink = pathlib.Path.unlink
        self._orig_path_rename = pathlib.Path.rename
        self._orig_path_replace = pathlib.Path.replace

        def p_write_text(p: pathlib.Path, data: str, *a: Any, **k: Any) -> int:
            refusal = guard._check("Path.write_text", p, "write")
            if refusal:
                raise PermissionError(refusal)
            return self._orig_path_write_text(p, data, *a, **k)  # type: ignore[arg-type]

        def p_write_bytes(p: pathlib.Path, data: bytes) -> int:
            refusal = guard._check("Path.write_bytes", p, "write")
            if refusal:
                raise PermissionError(refusal)
            return self._orig_path_write_bytes(p, data)  # type: ignore[arg-type]

        def p_unlink(p: pathlib.Path, missing_ok: bool = False) -> None:
            refusal = guard._check("Path.unlink", p, "delete")
            if refusal:
                raise PermissionError(refusal)
            return self._orig_path_unlink(p, missing_ok=missing_ok)  # type: ignore[arg-type]

        def p_rename(p: pathlib.Path, target: Any) -> pathlib.Path:
            for t in (p, target):
                refusal = guard._check("Path.rename", t, "path")
                if refusal:
                    raise PermissionError(refusal)
            return self._orig_path_rename(p, target)  # type: ignore[arg-type]

        def p_replace(p: pathlib.Path, target: Any) -> pathlib.Path:
            for t in (p, target):
                refusal = guard._check("Path.replace", t, "path")
                if refusal:
                    raise PermissionError(refusal)
            return self._orig_path_replace(p, target)  # type: ignore[arg-type]

        pathlib.Path.write_text = p_write_text  # type: ignore[assignment]
        pathlib.Path.write_bytes = p_write_bytes  # type: ignore[assignment]
        pathlib.Path.unlink = p_unlink  # type: ignore[assignment]
        pathlib.Path.rename = p_rename  # type: ignore[assignment]
        pathlib.Path.replace = p_replace  # type: ignore[assignment]

        if self.read_only:
            self._install_no_process()

        # shutil's tree/copy operations.
        import shutil

        self._shutil = shutil
        self._orig_shutil: dict = {}
        for name, arity in (("rmtree", 1), ("move", 2), ("copy2", 2), ("copyfile", 2), ("copytree", 2)):
            orig = getattr(shutil, name, None)
            if orig is None:
                continue
            self._orig_shutil[name] = orig

            def wrap_shutil(orig_fn: Callable[..., Any], n: int) -> Callable[..., Any]:
                def checked(*args: Any, **kwargs: Any) -> Any:
                    for a in args[:n]:
                        refusal = guard._check(f"shutil.{orig_fn.__name__}", a, "path")
                        if refusal:
                            raise PermissionError(refusal)
                    return orig_fn(*args, **kwargs)

                return checked

            setattr(shutil, name, wrap_shutil(orig, arity))

    def _install_no_process(self) -> None:
        """Read-only cells cannot start commands: a shell could write anywhere the tools refuse."""
        import subprocess

        message = "not permitted: starting a process. This mode is read-only; shell commands are not available."

        def refuse(*_a: Any, **_k: Any) -> Any:
            raise PermissionError(message)

        self._orig_popen_init = subprocess.Popen.__init__
        self._orig_os_system = os.system
        self._orig_os_popen = os.popen
        subprocess.Popen.__init__ = refuse  # type: ignore[assignment,method-assign]
        os.system = refuse  # type: ignore[assignment]
        os.popen = refuse  # type: ignore[assignment]

        # spawn/exec replace or start a process without going through Popen.
        self._orig_spawn_exec: dict = {}
        for name in dir(os):
            if not (name.startswith("spawn") or name.startswith("exec")):
                continue
            orig = getattr(os, name, None)
            if not callable(orig):
                continue
            self._orig_spawn_exec[name] = orig
            setattr(os, name, refuse)

        import multiprocessing.process as mp_process

        self._mp_process = mp_process
        self._orig_proc_start = mp_process.BaseProcess.start

        def blocked_start(proc: Any, *args: Any, **kwargs: Any) -> Any:
            raise PermissionError(message)

        mp_process.BaseProcess.start = blocked_start  # type: ignore[method-assign]

        self._ctypes_restores: list = []
        if os.name == "nt":
            import ctypes

            blocked = {"CreateProcessW", "CreateProcessA"}

            def make_getattr(orig_getattr: Callable[..., Any]) -> Callable[..., Any]:
                def guarded(dll: Any, name: str) -> Any:
                    if name in blocked:
                        raise PermissionError(message)
                    return orig_getattr(dll, name)

                return guarded

            for cls in (ctypes.WinDLL, ctypes.CDLL):
                orig_getattr = cls.__getattr__
                self._ctypes_restores.append((cls, orig_getattr))
                cls.__getattr__ = make_getattr(orig_getattr)  # type: ignore[method-assign]
            for loader in (ctypes.windll, ctypes.cdll):
                for dll in list(vars(loader).values()):
                    for api in blocked:
                        if api in getattr(dll, "__dict__", {}):
                            delattr(dll, api)

    def _uninstall_no_process(self) -> None:
        import subprocess

        if getattr(self, "_orig_popen_init", None) is None:
            return
        subprocess.Popen.__init__ = self._orig_popen_init  # type: ignore[method-assign]
        os.system = self._orig_os_system  # type: ignore[assignment]
        os.popen = self._orig_os_popen  # type: ignore[assignment]
        self._orig_popen_init = None
        for name, orig in getattr(self, "_orig_spawn_exec", {}).items():
            setattr(os, name, orig)
        self._orig_spawn_exec = {}
        if getattr(self, "_orig_proc_start", None) is not None:
            self._mp_process.BaseProcess.start = self._orig_proc_start  # type: ignore[method-assign]
            self._orig_proc_start = None
        for cls, orig in getattr(self, "_ctypes_restores", []):
            cls.__getattr__ = orig
        self._ctypes_restores = []

    def uninstall(self) -> None:
        """Restores the originals. Refusals raised PermissionError at the call site, so
        there is nothing to re-report."""
        builtins_mod = sys.modules["builtins"]
        if getattr(self, "_orig_open", None) is not None:
            builtins_mod.open = self._orig_open  # type: ignore[assignment]
        if getattr(self, "_orig_io_open", None) is not None:
            self._io.open = self._orig_io_open  # type: ignore[assignment]
            self._orig_io_open = None
        if getattr(self, "_orig_os_open", None) is not None:
            os.open = self._orig_os_open  # type: ignore[assignment]
            self._orig_os_open = None
        for name, orig in getattr(self, "_orig_os", {}).items():
            setattr(os, name, orig)
        pathlib.Path.write_text = self._orig_path_write_text  # type: ignore[assignment]
        pathlib.Path.write_bytes = self._orig_path_write_bytes  # type: ignore[assignment]
        pathlib.Path.unlink = self._orig_path_unlink  # type: ignore[assignment]
        pathlib.Path.rename = self._orig_path_rename  # type: ignore[assignment]
        pathlib.Path.replace = self._orig_path_replace  # type: ignore[assignment]
        for name, orig in getattr(self, "_orig_shutil", {}).items():
            setattr(self._shutil, name, orig)
        self._uninstall_no_process()
