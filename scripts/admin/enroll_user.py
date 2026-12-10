#!/usr/bin/env python3
"""Admin CLI for managing user enrollment in allowed_users."""

import argparse
import os
import re
import sys
from datetime import datetime, timezone

from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), ".env"))

import psycopg  # noqa: E402
from db import connect  # noqa: E402


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _connect():
    return connect()


def _normalise_email(value: str) -> str:
    """Trimmed and lower case, the form the sign-in guard compares (`lower(trim(email))`).

    The column's unique index is on the exact text, so a case or space variant would slip past it and
    leave two rows matching one sign-in.
    """
    return value.strip().lower()


_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
_HEX_PREFIX = re.compile(r"^[0-9a-f-]{8,36}$")


def _short(person_id: str) -> str:
    """The 8 hex characters that stand for a person in logs and alerts (lib/identity/resolve.ts `shortId`)."""
    return person_id.replace("-", "")[:8]


def _resolve(conn, reference: str) -> str:
    """The `allowed_users.id` an operator means: a full id, a prefix of at least 8 hex characters, or an email.

    Mirrors lib/identity/resolve.ts. Exits with a message when nothing or more than one person matches.
    """
    ref = reference.strip().lower()
    if "@" in ref:
        rows = conn.execute("SELECT id::text FROM allowed_users WHERE lower(trim(email)) = %s LIMIT 3", [ref]).fetchall()
    elif _UUID.match(ref):
        rows = conn.execute("SELECT id::text FROM allowed_users WHERE id = %s::uuid", [ref]).fetchall()
    elif _HEX_PREFIX.match(ref) and len(ref.replace("-", "")) >= 8:
        # Hex digits only (checked above), so no LIKE metacharacter reaches the query.
        rows = conn.execute(
            "SELECT id::text FROM allowed_users WHERE replace(id::text, '-', '') LIKE %s ORDER BY id LIMIT 5",
            [ref.replace("-", "") + "%"],
        ).fetchall()
    else:
        print("ERROR: not an id, an id prefix of at least 8 hex characters or an email.", file=sys.stderr)
        sys.exit(1)
    if not rows:
        print("ERROR: no one matches that reference.", file=sys.stderr)
        sys.exit(1)
    if len(rows) > 1:
        print(f"ERROR: more than one person matches; use more of the id ({', '.join(_short(r[0]) for r in rows)}).", file=sys.stderr)
        sys.exit(1)
    return rows[0][0]


def _email_owner(conn, email: str, except_id: str | None = None):
    """The short id of another row whose address is the same once trimmed and lower-cased, or None."""
    row = conn.execute(
        "SELECT id::text FROM allowed_users WHERE lower(trim(email)) = %s AND id IS DISTINCT FROM %s::uuid",
        [email, except_id],
    ).fetchone()
    return _short(row[0]) if row else None


def _read_netlify_toml_url() -> str:
    """Read the site URL from netlify.toml as a fallback for deploy check."""
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    toml_path = os.path.join(root, "netlify.toml")
    try:
        with open(toml_path) as f:
            content = f.read()
        # Look for url = "..." in [template.environment] or at top level
        match = re.search(r'NETLIFY_SITE_URL\s*=\s*"([^"]+)"', content)
        if match:
            return match.group(1)
        match = re.search(r'url\s*=\s*"([^"]+)"', content)
        if match:
            return match.group(1)
    except FileNotFoundError:
        pass
    return ""


def _deploy_check(skip: bool) -> None:
    if skip:
        return
    import urllib.request
    import urllib.error

    url = os.environ.get("NETLIFY_SITE_URL") or _read_netlify_toml_url()
    if not url:
        print(
            "WARNING: NETLIFY_SITE_URL not set and could not read from netlify.toml — "
            "skipping deploy check. Use --skip-deploy-check to silence this.",
            file=sys.stderr,
        )
        return
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=10) as resp:
            if resp.status < 200 or resp.status >= 300:
                print(
                    f"Deploy check failed: {url} returned {resp.status}. "
                    "Use --skip-deploy-check to bypass.",
                    file=sys.stderr,
                )
                sys.exit(1)
    except urllib.error.HTTPError as e:
        if e.code < 200 or e.code >= 300:
            print(
                f"Deploy check failed: {url} returned {e.code}. "
                "Use --skip-deploy-check to bypass.",
                file=sys.stderr,
            )
            sys.exit(1)
    except Exception as e:
        print(
            f"Deploy check failed: {url} raised {e}. Use --skip-deploy-check to bypass.",
            file=sys.stderr,
        )
        sys.exit(1)


def cmd_enroll(args) -> None:
    _deploy_check(args.skip_deploy_check)
    email = _normalise_email(args.email)
    conn = _connect()
    owner = _email_owner(conn, email)
    if owner:
        print(f"ERROR: the email {email} is already used by person {owner}.", file=sys.stderr)
        sys.exit(1)
    try:
        row = conn.execute(
            "INSERT INTO allowed_users (name, email, user_id, previous_user_id, enrolled_at, removed_at, reenrolled_at) "
            "VALUES (%s, %s, NULL, NULL, %s, NULL, NULL) RETURNING id::text",
            [args.name, email, _now()],
        ).fetchone()
        print(f"Enrolled {email} as person {_short(row[0])} (id {row[0]}).")
        print("The person only needs to sign in with that email; their account is bound on the first request (list_users.py --all shows people who have not signed in yet).")
    except psycopg.errors.UniqueViolation as e:
        print(f"ERROR: the email already exists: {e}", file=sys.stderr)
        sys.exit(1)
    except Exception as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)


def cmd_remove(args) -> None:
    conn = _connect()
    person_id = _resolve(conn, args.user)
    found = conn.execute("SELECT user_id::text FROM allowed_users WHERE id = %s::uuid", [person_id]).fetchone()
    if not found:
        print("ERROR: that person disappeared while resolving; nothing changed.", file=sys.stderr)
        sys.exit(1)
    user_id = found[0]

    try:
        with conn.transaction():
            conn.execute(
                "UPDATE allowed_users SET removed_at = %s WHERE id = %s::uuid",
                [_now(), person_id],
            )
            if args.purge_history and user_id:
                conn.execute("DELETE FROM schedule_history WHERE user_id = %s", [user_id])
                conn.execute("DELETE FROM schedules WHERE user_id = %s", [user_id])
        print(f"Removed person {_short(person_id)}.")
    except Exception as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)


def cmd_set_email(args) -> None:
    """Change the address a person signs in with.

    The data stays attached only when the person keeps the same Supabase account (the guard finds them
    by user_id first). A new account has a new id and falls through to the email match, which a row that
    was already moved once refuses with a 409; the warning below says how to release it.
    """
    email = _normalise_email(args.email)
    conn = _connect()
    person_id = _resolve(conn, args.user)
    row = conn.execute(
        "SELECT user_id::text, previous_user_id::text FROM allowed_users WHERE id = %s::uuid", [person_id]
    ).fetchone()
    if not row:
        print("ERROR: that person disappeared while resolving; nothing changed.", file=sys.stderr)
        sys.exit(1)
    owner = _email_owner(conn, email, person_id)
    if owner:
        print(f"ERROR: the email {email} is already used by person {owner}.", file=sys.stderr)
        sys.exit(1)
    try:
        conn.execute("UPDATE allowed_users SET email = %s WHERE id = %s::uuid", [email, person_id])
    except psycopg.errors.UniqueViolation:
        print(f"ERROR: the email {email} is already used by another row.", file=sys.stderr)
        sys.exit(1)
    except Exception as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
    print(f"Set the email of person {_short(person_id)} to {email}.")
    user_id, previous_user_id = row
    if user_id and previous_user_id:
        print(
            "WARNING: this person was already moved once (previous_user_id is set) and is bound to id "
            f"{user_id}. Signing in with the same Supabase account works. A different account gets a 409 "
            "account_conflict; to let it in, release the old id first:\n"
            f"  BEGIN; DELETE FROM schedules WHERE user_id = '{user_id}'; "
            f"UPDATE allowed_users SET previous_user_id = user_id, user_id = NULL WHERE id = '{person_id}'; COMMIT;\n"
            "Their next sign-in then moves their data to the new id, and the next coach:run writes a fresh schedule."
        )
    else:
        print("The person signs in with the new address. If it is a different Supabase account, their next sign-in binds or moves their data to it.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Manage user enrollment.")
    sub = parser.add_subparsers(dest="command", required=True)

    enroll = sub.add_parser("enroll", help="Add a person to the list; they sign in with this email")
    enroll.add_argument("--name", required=True, help="Display name")
    enroll.add_argument("--email", required=True, help="The address they will sign in with")
    enroll.add_argument("--skip-deploy-check", action="store_true", help="Skip live deploy check")
    enroll.set_defaults(func=cmd_enroll)

    remove = sub.add_parser("remove", help="Deactivate a person")
    remove.add_argument("--user", required=True, help="Person: an id, an id prefix of at least 8 hex characters, or an email")
    remove.add_argument("--purge-history", action="store_true", help="Delete schedule and schedule_history rows")
    remove.set_defaults(func=cmd_remove)

    set_email = sub.add_parser("set-email", help="Change the address a person signs in with")
    set_email.add_argument("--user", required=True, help="Person: an id, an id prefix of at least 8 hex characters, or an email")
    set_email.add_argument("--email", required=True, help="The new address")
    set_email.set_defaults(func=cmd_set_email)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
