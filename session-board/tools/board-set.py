"""board-set.py: edits the session board from the shell. Each argument is one change:

  "Section|+|state|text|note"   add a line (note optional)
  "Section|N|state|text|note"   replace line N (an empty state/text keeps it, an empty note removes it)
  "Section|N|-"                 remove line N
  ref=pr:owner/repo#N           (after an add or replace) tie that line to a pull request
  ref=agent:<id>                (after an add or replace) tie that line to a subagent; ref= removes it

Section is the start of a section title. States: run you todo date watch done.
"updated" is set to the current local time (the machine's time zone).

The board file is $BOARD when set, else this project's board in the plugin data folder
(see boardpath.py: keyed by the project root of the current folder).
`/board path` in the session prints the same path.
"""

import json
import os
import re
import sys
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from boardpath import board_path  # noqa: E402

STATES = {"run", "you", "todo", "date", "watch", "done"}
REF = re.compile(r"^(pr:[\w.-]+/[\w.-]+#\d+|agent:\S+)$")


def main(changes: list[str]) -> None:
    path = board_path()
    if not os.path.exists(path):
        sys.exit(f"no board at {path}: start a session with the session-board plugin, or set BOARD")
    with open(path) as f:
        board = json.load(f)
    last = None
    for arg in changes:
        if arg.startswith("ref="):
            ref = arg[4:]
            if last is None:
                sys.exit("ref= must follow an add or replace")
            if ref == "":
                last.pop("ref", None)
            elif REF.match(ref):
                last["ref"] = ref
            else:
                sys.exit(f"bad ref {ref!r}: use pr:owner/repo#N or agent:<id>")
            continue
        part = arg.split("|")
        section = next((s for s in board["sections"] if s["title"].startswith(part[0])), None)
        if section is None:
            sys.exit(f"no section starts with {part[0]!r}")
        items = section["items"]
        if part[1] == "+":
            item = {"state": part[2], "text": part[3]}
            if len(part) > 4 and part[4]:
                item["note"] = part[4]
            if item["state"] not in STATES:
                sys.exit(f"unknown state {item['state']!r}")
            items.append(item)
            last = item
        elif part[2] == "-":
            items.pop(int(part[1]))
            last = None
        else:
            item = items[int(part[1])]
            last = item
            if part[2]:
                if part[2] not in STATES:
                    sys.exit(f"unknown state {part[2]!r}")
                item["state"] = part[2]
            if len(part) > 3 and part[3]:
                item["text"] = part[3]
            if len(part) > 4:
                if part[4]:
                    item["note"] = part[4]
                else:
                    item.pop("note", None)
    board["updated"] = datetime.now().strftime("%Y-%m-%d %H:%M")
    text = json.dumps(board, indent=2, ensure_ascii=False)
    json.loads(text)
    with open(path, "w") as f:
        f.write(text + "\n")
    print("ok", board["updated"])


if __name__ == "__main__":
    main(sys.argv[1:])
