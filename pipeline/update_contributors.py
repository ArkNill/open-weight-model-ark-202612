#!/usr/bin/env python3
"""update_contributors.py — Maintainer-approved CONTRIBUTORS.md updater & GitHub identity resolver.

Uses Python standard library only so it runs fast in GitHub Actions without extra installs.
All user-supplied values should be passed via environment variables or CLI flags (never shell-interpolated).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

KST = dt.timezone(dt.timedelta(hours=9))
REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_FILE = REPO_ROOT / "CONTRIBUTORS.md"

START_MARKER = "<!-- CONTRIBUTORS-TABLE:START -->"
END_MARKER = "<!-- CONTRIBUTORS-TABLE:END -->"

GH_USERNAME_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$")
CTRL_RE = re.compile(r"[\x00-\x1f\x7f]+")
ROW_LOGIN_RE = re.compile(r"\[@([A-Za-z0-9-]+)\]\(https://github\.com/([A-Za-z0-9-]+)\)")

ALLOWED_CATEGORIES = (
    "피드백·제안",
    "버그 제보",
    "모델·스펙 제보",
    "벤치마크 실측",
    "문서·번역",
    "코드·UI",
)

LEAK_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("local-unix-home", re.compile(r"/home/[a-z0-9_.-]+/", re.I)),
    ("local-macos-home", re.compile(r"/Users/[a-z0-9_.-]+/", re.I)),
    ("local-win-home", re.compile(r"C:\\Users\\", re.I)),
    ("cgnat-vpn-ip", re.compile(r"\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b")),
    ("hf-token", re.compile(r"\bhf_[A-Za-z0-9]{20,}\b")),
    ("github-token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b")),
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("private-key-pem", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
]


@dataclass
class ContributorRow:
    login: str
    categories: list[str]
    notes: list[str]
    count: int
    last_date: str


def clean_inline_text(text: str, max_len: int) -> str:
    s = CTRL_RE.sub(" ", str(text or ""))
    s = s.replace("\\", "/").replace("|", "/").replace("`", "'").replace("<", "").replace(">", "")
    # Neutralize Markdown link/image/emphasis injection tokens while remaining round-trip idempotent
    s = re.sub(r"([\[\]()!*_~])", r"\\\1", s)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > max_len:
        s = s[: max_len - 1].rstrip("\\").rstrip() + "…"
    return s


def check_leaks(text: str, field_name: str) -> None:
    for rule_id, pat in LEAK_RULES:
        if pat.search(text):
            raise ValueError(f"{field_name} contains forbidden pattern ({rule_id})")


def normalize_username(raw: str) -> str:
    u = str(raw or "").strip().lstrip("@").strip()
    if not GH_USERNAME_RE.match(u):
        raise ValueError(f"Invalid GitHub username format: {raw!r}")
    return u


def resolve_github_user(username: str, token: str | None = None) -> tuple[str, int, str]:
    url = f"https://api.github.com/users/{username}"
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "open-weight-model-ark-contributor-credit",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            raise ValueError(f"GitHub user @{username} does not exist (HTTP 404)") from exc
        raise ValueError(f"GitHub API lookup failed for @{username} (HTTP {exc.code})") from exc
    except Exception as exc:
        raise ValueError(f"GitHub API request error for @{username}: {exc}") from exc

    user_type = str(data.get("type") or "")
    if user_type != "User":
        raise ValueError(f"@{username} is type={user_type!r}; only personal GitHub User accounts can be credited")

    login = normalize_username(str(data.get("login") or ""))
    uid = data.get("id")
    if not isinstance(uid, int) or uid <= 0:
        raise ValueError(f"Unexpected numeric id for @{login}: {uid!r}")

    noreply_email = f"{uid}+{login}@users.noreply.github.com"
    return login, uid, noreply_email


def parse_table_rows(section: str) -> list[ContributorRow]:
    rows: list[ContributorRow] = []
    for line in section.splitlines():
        s = line.strip()
        if not s.startswith("|") or not s.endswith("|"):
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if len(cells) != 5:
            continue
        if cells[0] == "GitHub" or set(cells[0]) <= {"-", ":"}:
            continue
        m = ROW_LOGIN_RE.search(cells[0])
        if not m:
            continue
        login = m.group(1)
        cats = [c.strip() for c in cells[1].split(",") if c.strip()]
        notes = [n.strip() for n in cells[2].split(" / ") if n.strip()]
        try:
            cnt = max(1, int(cells[3]))
        except ValueError:
            cnt = 1
        last_date = cells[4]
        rows.append(ContributorRow(login=login, categories=cats, notes=notes, count=cnt, last_date=last_date))
    return rows


def render_table(rows: list[ContributorRow]) -> str:
    sorted_rows = sorted(
        rows,
        key=lambda r: (-r.count, -int(re.sub(r"\D", "", r.last_date) or "0"), r.login.lower()),
    )
    lines = [
        "| GitHub | 기여 분야 | 주요 기여 내역 | 횟수 | 최근 반영일 |",
        "|---|---|---|---:|---|",
    ]
    for r in sorted_rows:
        cat_str = ", ".join(r.categories) if r.categories else "피드백·제안"
        note_str = " / ".join(r.notes[-3:])
        if len(note_str) > 220:
            note_str = note_str[:219].rstrip() + "…"
        lines.append(
            f"| [@{r.login}](https://github.com/{r.login}) | {cat_str} | {note_str} | {r.count} | {r.last_date} |"
        )
    return "\n".join(lines)


def upsert_contributor_with_status(
    md_text: str,
    login: str,
    category: str,
    contribution: str,
    source_ref: str = "",
    date_str: str | None = None,
) -> tuple[str, bool]:
    if START_MARKER not in md_text or END_MARKER not in md_text:
        raise ValueError(f"Missing table markers ({START_MARKER} .. {END_MARKER})")
    s_idx = md_text.index(START_MARKER) + len(START_MARKER)
    e_idx = md_text.index(END_MARKER)
    if e_idx < s_idx:
        raise ValueError("Malformed table markers order")

    clean_login = normalize_username(login)
    clean_cat = clean_inline_text(category, 24)
    if clean_cat not in ALLOWED_CATEGORIES:
        raise ValueError(f"Unsupported category {clean_cat!r}; allowed: {', '.join(ALLOWED_CATEGORIES)}")
    clean_contrib = clean_inline_text(contribution, 140)
    if not clean_contrib:
        raise ValueError("Contribution summary must not be empty")
    clean_ref = clean_inline_text(source_ref, 40) if source_ref else ""

    check_leaks(clean_contrib, "contribution")
    if clean_ref:
        check_leaks(clean_ref, "source_ref")

    entry_note = f"{clean_contrib} ({clean_ref})" if clean_ref else clean_contrib
    today = date_str or dt.datetime.now(KST).strftime("%Y-%m-%d")
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", today):
        raise ValueError(f"Invalid date format: {today!r}")

    rows = parse_table_rows(md_text[s_idx:e_idx])
    found = None
    for r in rows:
        if r.login.lower() == clean_login.lower():
            found = r
            break

    if found:
        already_has_cat = clean_cat in found.categories
        already_has_note = entry_note in found.notes
        if already_has_cat and already_has_note:
            return md_text, False
        found.login = clean_login
        if not already_has_cat:
            found.categories.append(clean_cat)
        if not already_has_note:
            found.notes.append(entry_note)
        found.count += 1
        found.last_date = today
    else:
        rows.append(
            ContributorRow(
                login=clean_login,
                categories=[clean_cat],
                notes=[entry_note],
                count=1,
                last_date=today,
            )
        )

    rendered = "\n" + render_table(rows) + "\n"
    new_md = md_text[:s_idx] + rendered + md_text[e_idx:]
    if new_md == md_text:
        return md_text, False
    return new_md, True


def upsert_contributor(
    md_text: str,
    login: str,
    category: str,
    contribution: str,
    source_ref: str = "",
    date_str: str | None = None,
) -> str:
    new_md, _ = upsert_contributor_with_status(
        md_text,
        login=login,
        category=category,
        contribution=contribution,
        source_ref=source_ref,
        date_str=date_str,
    )
    return new_md


def write_github_output(path_str: str, kv: dict[str, str]) -> None:
    p = Path(path_str)
    with p.open("a", encoding="utf-8") as fh:
        for k, v in kv.items():
            safe_v = CTRL_RE.sub(" ", str(v)).strip()
            fh.write(f"{k}={safe_v}\n")


def main() -> int:
    ap = argparse.ArgumentParser(description="Update CONTRIBUTORS.md with maintainer-approved contributor credit")
    ap.add_argument("--username", default=os.environ.get("INPUT_USERNAME", ""))
    ap.add_argument("--category", default=os.environ.get("INPUT_CATEGORY", "피드백·제안"))
    ap.add_argument("--contribution", default=os.environ.get("INPUT_CONTRIBUTION", ""))
    ap.add_argument("--source-ref", default=os.environ.get("INPUT_SOURCE_REF", ""))
    ap.add_argument("--file", default=str(DEFAULT_FILE))
    ap.add_argument("--date", default="")
    ap.add_argument("--resolve-github", action="store_true", help="Verify user via GitHub REST API and build noreply email")
    ap.add_argument("--github-output", default="", help="Path to $GITHUB_OUTPUT")
    ap.add_argument("--dry-run", action="store_true", help="Print updated markdown without writing file")
    args = ap.parse_args()

    try:
        username = normalize_username(args.username)
        if args.resolve_github:
            login, uid, noreply_email = resolve_github_user(username, os.environ.get("GITHUB_TOKEN"))
        else:
            login = username
            uid = 0
            noreply_email = f"{login}@users.noreply.github.com"

        target = Path(args.file)
        old_md = target.read_text(encoding="utf-8")
        new_md, changed = upsert_contributor_with_status(
            old_md,
            login=login,
            category=args.category,
            contribution=args.contribution,
            source_ref=args.source_ref,
            date_str=args.date or None,
        )

        if args.dry_run:
            print(new_md)
        elif changed:
            target.write_text(new_md, encoding="utf-8")

        clean_contrib = clean_inline_text(args.contribution, 100)
        clean_cat = clean_inline_text(args.category, 24)
        commit_title = f"docs(contributors): credit @{login} ({clean_cat})"

        if args.github_output:
            write_github_output(
                args.github_output,
                {
                    "login": login,
                    "user_id": str(uid),
                    "email": noreply_email,
                    "category": clean_cat,
                    "contribution": clean_contrib,
                    "commit_title": commit_title,
                    "changed": "true" if changed else "false",
                },
            )
        status_label = "CREDIT OK" if changed else "CREDIT UNCHANGED (idempotent)"
        print(f"{status_label}: @{login} <{noreply_email}> | {clean_cat} | {clean_contrib}")
        return 0
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
