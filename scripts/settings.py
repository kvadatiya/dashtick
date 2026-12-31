#!/usr/bin/env python3
"""Read .env as data (never execute it). Shell environment takes precedence."""
import os
import re
import shlex
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_env():
    p = ROOT / ".env"
    if not p.exists():
        return
    exports = {}
    for n, line in enumerate(p.read_text().splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        if "=" not in line:
            raise SystemExit(f".env:{n}: expected KEY=VALUE")
        k, v = (x.strip() for x in line.split("=", 1))
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", k):
            raise SystemExit(f".env:{n}: invalid variable name")
        if len(v) >= 2 and v[0] == v[-1] and v[0] in ("'", '"'):
            v = v[1:-1]
        if k not in os.environ:
            os.environ[k] = v
            exports[k] = v
    return exports


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    for k, v in (load_env() or {}).items():
        print(f"export {k}={shlex.quote(v)}")
