#!/usr/bin/env python3
"""List enrolled users from the allowed_users table."""

import argparse
import os

from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), ".env"))

from db import connect  # noqa: E402


def derive_state(user_id, removed_at) -> str:
    """`removed` when deactivated, `unbound` while the person has not signed in yet, else `active`."""
    if removed_at:
        return "removed"
    if user_id is None:
        return "unbound"
    return "active"


def main() -> None:
    parser = argparse.ArgumentParser(description="List enrolled users.")
    parser.add_argument("--all", action="store_true", help="Show all states (default: active only)")
    args = parser.parse_args()

    conn = connect()

    query = "SELECT id::text, name, email, user_id::text, enrolled_at, removed_at FROM allowed_users"
    if not args.all:
        query += " WHERE user_id IS NOT NULL AND removed_at IS NULL"
    query += " ORDER BY enrolled_at DESC"

    rows = conn.execute(query).fetchall()

    if not rows:
        print("No users found.")
        return

    header = f"{'id':<10} {'name':<20} {'email':<30} {'state':<10} {'enrolled_at':<24}"
    print(header)
    print("-" * len(header))
    for row in rows:
        person_id, name, email, user_id, enrolled_at, removed_at = row
        state = derive_state(user_id, removed_at)
        # The short id is what the logs and alerts show; any 8 or more characters of the full id work as --user.
        print(f"{person_id.replace('-', '')[:8]:<10} {name:<20} {email:<30} {state:<10} {enrolled_at:<24}")


if __name__ == "__main__":
    main()
