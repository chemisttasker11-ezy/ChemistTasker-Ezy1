#!/usr/bin/env python3
"""Exact restore checks and original-column data preservation across an upgrade."""
import argparse
import json
import re

# pg_dump/restore can deparse an array-wide text cast as the same per-item casts.
# This exception matches this exact table/name and these exact complete predicates.
# No constraint is omitted and no arbitrary cast/whitespace normalization occurs.
CHECK_ID = ('attendance_provisionalattendance', 'provisional_decision_timestamp_matches_status')
EQUIVALENT_CHECKS = frozenset({"CHECK ((((decided_at IS NULL) AND ((status)::text = 'PENDING'::text)) OR ((decided_at IS NOT NULL) AND ((status)::text = ANY (ARRAY[('APPROVED'::character varying)::text, ('REJECTED'::character varying)::text])))))", "CHECK ((((decided_at IS NULL) AND ((status)::text = 'PENDING'::text)) OR ((decided_at IS NOT NULL) AND ((status)::text = ANY ((ARRAY['APPROVED'::character varying, 'REJECTED'::character varying])::text[])))))"})

# The populated engine rehearsal observed the same exact deparse for this one
# additional constraint. Keep the complete predicates and identity explicit;
# no other kind, quantity bound, boolean shape, cast or whitespace is accepted.
LEAVE_CREDIT_CHECK_ID = ('workforce_leavebalanceentry', 'wf_lb_credit_nonnegative')
LEAVE_CREDIT_EQUIVALENT_CHECKS = frozenset({"CHECK (((NOT ((kind)::text = ANY ((ARRAY['OPENING'::character varying, 'ACCRUAL'::character varying])::text[]))) OR (quantity >= (0)::numeric)))", "CHECK (((NOT ((kind)::text = ANY (ARRAY[('OPENING'::character varying)::text, ('ACCRUAL'::character varying)::text]))) OR (quantity >= (0)::numeric)))"})


def compare(before, after):
    before, after = dict(before), dict(after)
    left = before.pop('constraints')
    right = after.pop('constraints')
    if before != after:
        raise AssertionError('Restored data/schema/sequence inventory differs')
    if len(left) != len(right):
        raise AssertionError('Restored constraint count differs')
    for expected, actual in zip(left, right):
        if expected == actual:
            continue
        if (tuple(expected[:2]) == tuple(actual[:2]) == CHECK_ID
                and expected[2] in EQUIVALENT_CHECKS and actual[2] in EQUIVALENT_CHECKS):
            print('Equivalent PostgreSQL text-array deparse verified: ' + CHECK_ID[1])
            continue
        if (tuple(expected[:2]) == tuple(actual[:2]) == LEAVE_CREDIT_CHECK_ID
                and expected[2] in LEAVE_CREDIT_EQUIVALENT_CHECKS
                and actual[2] in LEAVE_CREDIT_EQUIVALENT_CHECKS):
            print('Equivalent PostgreSQL text-array deparse verified: ' + LEAVE_CREDIT_CHECK_ID[1])
            continue
        raise AssertionError('Restored constraint differs: ' + str(expected[:2]))


def compare_upgrade(before, upgraded, candidate):
    """Allow additive migrations while checking every pre-existing application cell."""
    if not before['encrypted_identity'] == upgraded['encrypted_identity'] == candidate['encrypted_identity']:
        raise AssertionError('Encrypted identity changed during upgrade')
    tables = before['tables']
    projected = upgraded.get('preexisting_tables')
    if (not tables or not isinstance(projected, dict) or set(projected) != set(tables)
            or not set(tables).issubset(upgraded['tables'])):
        raise AssertionError('Pre-existing table projection is missing or differs')
    old_columns = {tuple(row[:2]): row for row in before['columns']}
    new_columns = {tuple(row[:2]): row for row in upgraded['columns']}
    if len(old_columns) != len(before['columns']) or len(new_columns) != len(upgraded['columns']):
        raise AssertionError('Duplicate column identity in recovery inventory')
    for key, definition in old_columns.items():
        if new_columns.get(key) != definition:
            raise AssertionError('Pre-existing column changed: ' + str(key))
    if [row for row in upgraded['columns'] if tuple(row[:2]) in old_columns] != before['columns']:
        raise AssertionError('Pre-existing column order changed')
    # These three Django-generated tables legitimately gain migration metadata.
    metadata = {'django_migrations', 'django_content_type', 'auth_permission'}
    for table, expected in tables.items():
        if not any(row[0] == table for row in before['columns']):
            raise AssertionError('Pre-existing column inventory is missing: ' + table)
        actual = projected[table]
        for fingerprint in (expected, actual):
            if (not isinstance(fingerprint, (list, tuple)) or len(fingerprint) != 2
                    or type(fingerprint[0]) is not int or fingerprint[0] < 0
                    or not isinstance(fingerprint[1], str)
                    or re.fullmatch(r'[0-9a-f]{32}', fingerprint[1]) is None):
                raise AssertionError('Invalid pre-existing row fingerprint: ' + table)
        if table not in metadata and actual != expected:
            raise AssertionError('Pre-existing rows changed: ' + table)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--upgrade', action='store_true')
    parser.add_argument('inventories', nargs='+')
    args = parser.parse_args()
    if len(args.inventories) != (3 if args.upgrade else 2):
        parser.error('Supply baseline, upgraded and candidate inventories for --upgrade; otherwise before and restored')
    inventories = []
    for path in args.inventories:
        with open(path) as source:
            inventories.append(json.load(source))
    (compare_upgrade if args.upgrade else compare)(*inventories)
