"""boardpath.py: where a project's session board lives, as the plugin finds it.

$BOARD when set, else <config dir>/plugins/data/session-board-session-kit/boards/<slug>-<hash>.json,
keyed by the project root: the git top level of the folder, else the folder itself.
<config dir> is $CLAUDE_CONFIG_DIR, else ~/.claude.

The same rule is spelled in session-board/hooks/paths.ts and idle-compact/hooks/register.ts;
change all three together. Run it to print the path for the current folder.
"""

import os
import re
import subprocess
from typing import Optional

DATA_ID = "session-board-session-kit"


def hash8(text: str) -> str:
    """32-bit FNV-1a over the text's code points, as 8 hex digits."""
    h = 0x811C9DC5
    for ch in text:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


def project_key(root: str) -> str:
    trimmed = root.rstrip("/")
    base = trimmed[trimmed.rfind("/") + 1 :]
    slug = re.sub(r"[^a-z0-9]+", "-", base.lower()).strip("-")[:32] or "project"
    return f"{slug}-{hash8(trimmed or '/')}"


def project_root(folder: Optional[str] = None) -> str:
    folder = folder or os.getcwd()
    try:
        top = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"], cwd=folder, capture_output=True, text=True, timeout=5
        )
        if top.returncode == 0 and top.stdout.strip():
            return top.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return folder


def board_path(folder: Optional[str] = None) -> str:
    if os.environ.get("BOARD"):
        return os.environ["BOARD"]
    config = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")
    key = project_key(project_root(folder))
    return os.path.join(config.rstrip("/"), "plugins", "data", DATA_ID, "boards", key + ".json")


if __name__ == "__main__":
    print(board_path())
