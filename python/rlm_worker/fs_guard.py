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


def _norm(path: str) -> str:
    try:
        return os.path.normcase(os.path.realpath(path))
    except (OSError, ValueError, TypeError):
        return os.path.normcase(os.path.abspath(str(path)))


class FsGuard:
    """Installed around each cell by the kernel (see worker.py `Kernel.execute`)."""

    def __init__(self, root: str) -> None:
        self.root = _norm(root)
        self.temp = _norm(tempfile.gettempdir())
        # Paths the host approved for this cell via an fs tool; edits through tools are
        # reviewed already, so the write-back through plain open() must not re-fail.
        self.allowed: Set[str] = set()

    # ---- policy ---------------------------------------------------------------

    def _writable(self, path: str) -> bool:
        p = _norm(path)
        return p == self.root or p.startswith(self.root + os.sep) or p.startswith(self.temp + os.sep) or p in self.allowed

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
        writing = any(c in mode for c in "wax+") and closefd and opener is None
        if writing:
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

    def uninstall(self) -> None:
        """Restores the originals. Refusals raised PermissionError at the call site, so
        there is nothing to re-report."""
        builtins_mod = sys.modules["builtins"]
        if getattr(self, "_orig_open", None) is not None:
            builtins_mod.open = self._orig_open  # type: ignore[assignment]
        for name, orig in getattr(self, "_orig_os", {}).items():
            setattr(os, name, orig)
        pathlib.Path.write_text = self._orig_path_write_text  # type: ignore[assignment]
        pathlib.Path.write_bytes = self._orig_path_write_bytes  # type: ignore[assignment]
        pathlib.Path.unlink = self._orig_path_unlink  # type: ignore[assignment]
        pathlib.Path.rename = self._orig_path_rename  # type: ignore[assignment]
        pathlib.Path.replace = self._orig_path_replace  # type: ignore[assignment]
        for name, orig in getattr(self, "_orig_shutil", {}).items():
            setattr(self._shutil, name, orig)
