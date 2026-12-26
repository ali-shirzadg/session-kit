"""Finds the board file of the project a shell stands in. Used by board-set.py and view.py.

$BOARD when set, else, under $CLAUDE_CONFIG_DIR (or ~/.claude):
plugins/data/session-board-session-kit/boards/<folder name>-<hash of the project path>.json

The project is the git repository's main working tree, so worktrees share its
board. Outside git it is the nearest folder, from here up, that has a board.
The same rule is in session-board/hooks/paths.ts and idle-compact/hooks/register.ts;
change all three together.
"""

import hashlib
import os
import re
import subprocess

DATA_ID = "session-board-session-kit"


def board_file(root: str) -> str:
    config = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")
    root = root.rstrip("/") or "/"
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", root.split("/")[-1])[:60] or "root"
    digest = hashlib.sha256(root.encode()).hexdigest()[:12]
    return os.path.join(config.rstrip("/"), "plugins", "data", DATA_ID, "boards", f"{name}-{digest}.json")


def _git(*args: str) -> str:
    try:
        run = subprocess.run(["git", "rev-parse", *args], capture_output=True, text=True)
    except OSError:
        return ""
    return run.stdout.strip() if run.returncode == 0 else ""


def git_root() -> str:
    """The main working tree's root, or "" outside git."""
    top = _git("--show-toplevel")
    common = _git("--git-common-dir")
    if top and common:
        common = os.path.realpath(common)
        if os.path.basename(common) == ".git":
            return os.path.dirname(common)
    return top


def board_path() -> str:
    if os.environ.get("BOARD"):
        return os.environ["BOARD"]
    root = git_root()
    if root:
        return board_file(root)
    here = folder = os.getcwd()
    while True:
        if os.path.exists(board_file(folder)):
            return board_file(folder)
        parent = os.path.dirname(folder)
        if parent == folder:
            return board_file(here)
        folder = parent
