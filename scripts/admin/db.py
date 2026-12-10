"""Postgres connection shared by the admin scripts.

Reads DATABASE_URL (the Supabase connection string). The connection is in autocommit mode: a
failed statement does not poison the following ones, and a group of writes that must succeed or
fail together goes in `with conn.transaction():`.
"""

import os
import sys


def connect():
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("ERROR: DATABASE_URL must be set", file=sys.stderr)
        sys.exit(1)

    import psycopg

    # prepare_threshold=None: the Supabase transaction pooler cannot keep prepared statements.
    return psycopg.connect(url, autocommit=True, prepare_threshold=None)


def is_missing_table(error) -> bool:
    """True only for "relation does not exist" (SQLSTATE 42P01), not for a missing column or role."""
    import psycopg

    return isinstance(error, psycopg.errors.UndefinedTable)
