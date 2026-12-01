"""Controls against the actual PostgreSQL dump/restore deparse observed in CI."""
import copy
import json
from pathlib import Path
import runpy
import unittest

ROOT = Path(__file__).resolve().parent
comparison = runpy.run_path(str(ROOT / 'compare-recovery-inventories.py'))
compare = comparison['compare']
compare_upgrade = comparison['compare_upgrade']
EVIDENCE = json.loads((ROOT / 'recovery-inventory-fixture.json').read_text())


class RecoveryComparisonContracts(unittest.TestCase):
    def test_actual_postgres_equivalent_casts_preserve_schema(self):
        compare(EVIDENCE['before'], EVIDENCE['after'])

    def test_identity_and_reverse_comparisons(self):
        compare(EVIDENCE['before'], EVIDENCE['before'])
        compare(EVIDENCE['after'], EVIDENCE['before'])

    def test_another_predicate_is_never_hidden_by_the_cast_exception(self):
        actual = copy.deepcopy(EVIDENCE['after'])
        actual['constraints'][0][2] = actual['constraints'][0][2].replace('REJECTED', 'APPROVED')
        with self.assertRaises(AssertionError):
            compare(EVIDENCE['before'], actual)

    def test_missing_constraint_or_changed_identity_fails(self):
        for constraints in ([], [['different_table', *EVIDENCE['after']['constraints'][0][1:]]]):
            with self.subTest(constraints=constraints), self.assertRaises(AssertionError):
                compare(EVIDENCE['before'], dict(EVIDENCE['after'], constraints=constraints))

    def test_data_schema_or_sequence_change_fails(self):
        for key in ('tables', 'columns', 'sequences'):
            with self.subTest(key=key), self.assertRaises(AssertionError):
                compare(EVIDENCE['before'], dict(EVIDENCE['after'], **{key: 'changed'}))


class LeaveCreditComparisonContracts(unittest.TestCase):
    """Only the actual model's two complete PostgreSQL spellings are equivalent."""
    def setUp(self):
        original = "CHECK (((NOT ((kind)::text = ANY ((ARRAY['OPENING'::character varying, 'ACCRUAL'::character varying])::text[]))) OR (quantity >= (0)::numeric)))"
        restored = "CHECK (((NOT ((kind)::text = ANY (ARRAY[('OPENING'::character varying)::text, ('ACCRUAL'::character varying)::text]))) OR (quantity >= (0)::numeric)))"
        self.before = {'tables': {'workforce_leavebalanceentry': [4, '0' * 32]},
            'columns': [['workforce_leavebalanceentry', 'kind', 'character varying', 'NO', None]],
            'sequences': [['workforce_leavebalanceentry_id_seq', 4]],
            'encrypted_identity': 'synthetic-ciphertext-hash',
            'constraints': [['workforce_leavebalanceentry', 'wf_lb_credit_nonnegative', original]]}
        self.after = copy.deepcopy(self.before)
        self.after['constraints'][0][2] = restored

    def test_exact_equivalence_works_in_both_directions_and_identity(self):
        compare(self.before, self.after)
        compare(self.after, self.before)
        compare(self.before, self.before)
        compare(self.after, self.after)

    def test_changed_kind_sign_bound_and_boolean_shape_are_rejected(self):
        replacements = [('OPENING', 'ADJUSTMENT'), ('ACCRUAL', 'REVERSAL'),
                        ('quantity >=', 'quantity <='), ('(0)::numeric', '(1)::numeric'),
                        ('NOT ', ''), (' OR ', ' AND ')]
        for before, after in replacements:
            actual = copy.deepcopy(self.after)
            actual['constraints'][0][2] = actual['constraints'][0][2].replace(before, after)
            with self.subTest(change=(before, after)), self.assertRaisesRegex(AssertionError, 'Restored constraint differs'):
                compare(self.before, actual)

    def test_same_predicate_pair_under_any_other_table_or_name_is_rejected(self):
        for index, value in [(0, 'another_table'), (1, 'another_constraint')]:
            before, after = copy.deepcopy(self.before), copy.deepcopy(self.after)
            before['constraints'][0][index] = after['constraints'][0][index] = value
            with self.subTest(identity=value), self.assertRaisesRegex(AssertionError, 'Restored constraint differs'):
                compare(before, after)

    def test_missing_and_extra_constraint_are_rejected(self):
        for constraints in [[], self.after['constraints'] * 2]:
            with self.subTest(count=len(constraints)), self.assertRaisesRegex(AssertionError, 'constraint count differs'):
                compare(self.before, dict(self.after, constraints=constraints))

    def test_unlisted_cast_or_whitespace_spelling_is_not_normalized(self):
        for old, new in [('(kind)::text', '(kind)::character varying'), (' OR ', '  OR '),
                         ("'OPENING'::character varying", "'OPENING'::text")]:
            actual = copy.deepcopy(self.after)
            actual['constraints'][0][2] = actual['constraints'][0][2].replace(old, new)
            with self.subTest(change=(old, new)), self.assertRaisesRegex(AssertionError, 'Restored constraint differs'):
                compare(self.before, actual)

    def test_data_columns_sequences_and_encrypted_identity_still_compare_exactly(self):
        for key in ['tables', 'columns', 'sequences', 'encrypted_identity']:
            with self.subTest(key=key), self.assertRaisesRegex(AssertionError, 'data/schema/sequence inventory differs'):
                compare(self.before, dict(self.after, **{key: 'changed'}))


class UpgradeDataPreservationContracts(unittest.TestCase):
    def setUp(self):
        self.before = {
            'encrypted_identity': 'same-ciphertext-hash',
            'tables': {'users_user': [1, '54f98173f2f86fd3eda9d7ef056f2b1d']},
            'columns': [
                ['users_user', 'id', 'bigint', 'NO', None],
                ['users_user', 'email', 'character varying', 'NO', None],
            ],
        }
        self.upgraded = copy.deepcopy(self.before)
        self.upgraded['columns'].append(['users_user', 'pending_mobile_number', 'character varying', 'YES', None])
        self.upgraded['tables']['users_user'] = [1, '44910c6d40fe0cc12b548cd05f6a840a']
        self.upgraded['preexisting_tables'] = copy.deepcopy(self.before['tables'])
        self.candidate = copy.deepcopy(self.upgraded)

    def test_additive_column_changes_full_row_hash_but_preserves_every_original_cell(self):
        compare_upgrade(self.before, self.upgraded, self.candidate)

    def test_changed_original_cell_deleted_row_or_duplicate_row_is_rejected(self):
        for actual in ([1, '0' * 32], [0, 'd41d8cd98f00b204e9800998ecf8427e'], [2, '0' * 32]):
            with self.subTest(actual=actual), self.assertRaisesRegex(AssertionError, 'Pre-existing rows changed'):
                upgraded = copy.deepcopy(self.upgraded)
                upgraded['preexisting_tables']['users_user'] = actual
                compare_upgrade(self.before, upgraded, self.candidate)

    def test_removed_table_or_missing_extra_empty_invalid_projection_is_rejected(self):
        variants = [None, {}, {'unexpected_table': [0, 'd41d8cd98f00b204e9800998ecf8427e']},
                    {'users_user': []}, {'users_user': [-1, '0' * 32]}, {'users_user': [1, 'invalid']},
                    {'users_user': [True, '0' * 32]}]
        for projection in variants:
            with self.subTest(projection=projection), self.assertRaises(AssertionError):
                compare_upgrade(self.before, dict(self.upgraded, preexisting_tables=projection), self.candidate)
        with self.assertRaises(AssertionError):
            compare_upgrade(self.before, dict(self.upgraded, tables={}), self.candidate)

    def test_original_column_removal_rename_type_nullability_default_or_order_change_fails(self):
        variants = [self.upgraded['columns'][1:], list(reversed(self.upgraded['columns']))]
        for index, value in ((1, 'renamed_email'), (2, 'text'), (3, 'YES'), (4, "''::character varying")):
            columns = copy.deepcopy(self.upgraded['columns'])
            columns[1][index] = value
            variants.append(columns)
        for columns in variants:
            with self.subTest(columns=columns), self.assertRaises(AssertionError):
                compare_upgrade(self.before, dict(self.upgraded, columns=columns), self.candidate)

    def test_missing_or_duplicate_baseline_columns_cannot_prove_preservation(self):
        for columns in ([], self.before['columns'] + [self.before['columns'][0]]):
            with self.subTest(columns=columns), self.assertRaises(AssertionError):
                compare_upgrade(dict(self.before, columns=columns), self.upgraded, self.candidate)

    def test_identity_change_at_either_phase_is_rejected(self):
        with self.assertRaises(AssertionError):
            compare_upgrade(self.before, dict(self.upgraded, encrypted_identity='changed'), self.candidate)
        with self.assertRaises(AssertionError):
            compare_upgrade(self.before, self.upgraded, dict(self.candidate, encrypted_identity='changed'))

    def test_full_restore_still_rejects_an_added_or_changed_column(self):
        before = dict(self.before, constraints=[], sequences=[])
        after = dict(self.upgraded, constraints=[], sequences=[])
        with self.assertRaisesRegex(AssertionError, 'Restored data/schema/sequence inventory differs'):
            compare(before, after)
