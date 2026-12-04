"""Public serializer imports and field contracts retained through F03 extraction.

The compact snapshot was measured against the original implementations before
extraction. Behavior-specific suites remain the authority for writes and policy.
Reviewed F2 additions expose store holiday region, part-day windows and calendar
status through the pharmacy nested in MyShift, ShiftOffer and Shift serializers.
"""
import ast
import hashlib
import importlib
import json
from pathlib import Path

from django.db import connection
from django.test import SimpleTestCase
from rest_framework import serializers


ROOT = Path(__file__).resolve().parents[1]


def field_contract(field, depth=0):
    result = {key: getattr(field, key) for key in ("required", "read_only", "write_only", "allow_null")}
    result["type"] = type(field).__name__
    result["source"] = field.source
    for key in ("max_length", "min_length", "max_digits", "decimal_places", "allow_blank", "allow_empty", "min_value", "max_value"):
        value = getattr(field, key, None)
        if value is not None:
            result[key] = str(value)
    # Relation choices evaluate querysets: only static ChoiceField choices are a
    # field contract. This SimpleTestCase rejects accidental database evaluation.
    choices = field.choices if isinstance(field, serializers.ChoiceField) else None
    if choices is not None:
        result["choices"] = [[str(key), str(value)] for key, value in choices.items()]
    result["validators"] = [type(value).__name__ for value in field.validators]
    default = field.default
    if default is serializers.empty:
        result["default"] = "empty"
    elif callable(default):
        result["default"] = getattr(default, "__qualname__", type(default).__name__)
    else:
        result["default"] = str(default)
    if depth < 4:
        if isinstance(field, serializers.ListSerializer):
            result["child"] = field_contract(field.child, depth + 1)
        elif isinstance(field, serializers.BaseSerializer):
            result["fields"] = {name: field_contract(value, depth + 1) for name, value in field.fields.items()}
    return result


class SerializerDecompositionContracts(SimpleTestCase):
    def test_original_field_contracts_remain_unchanged(self):
        # DRF derives integer bounds from the active database backend. Both
        # snapshots were measured on the unsplit F01 tree, not accepted from
        # this extraction's failing output. Unsupported vendors fail explicitly.
        filenames = {
            "sqlite": "serializer_field_contracts.json",
            "postgresql": "serializer_field_contracts.postgresql.json",
        }
        self.assertIn(connection.vendor, filenames)
        expected = json.loads((ROOT / "core/contracts" / filenames[connection.vendor]).read_text(encoding="utf-8"))
        self.assertEqual(len(expected), 27)
        for qualified, contract in expected.items():
            with self.subTest(serializer=qualified):
                domain, name = qualified.split(".")
                cls = getattr(importlib.import_module(f"{domain}.serializers"), name)
                actual = field_contract(cls())
                # The existing web contract stays pinned to the original F01
                # snapshot. W3 adds a worker-scoped, read-only occurrence
                # projection without changing any legacy field. Validate the
                # exact extension, then verify the historical contract verbatim
                # instead of silently refreshing its fingerprint.
                if qualified == "shifts.MyShiftSerializer":
                    extension = actual["fields"].pop("assigned_occurrences", None)
                    self.assertEqual(extension, {
                        "required": False,
                        "read_only": True,
                        "write_only": False,
                        "allow_null": False,
                        "type": "SerializerMethodField",
                        "source": "*",
                        "validators": [],
                        "default": "empty",
                    })
                if qualified == "shifts.ShiftOfferSerializer":
                    # D02 adds a separate paid deadline without replacing the
                    # legacy and fee-waived deadline or accepting either as input.
                    for name in ("pay_by_at", "payment_due_at"):
                        self.assertEqual(actual["fields"].pop(name, None), {
                            "required": False, "read_only": True, "write_only": False,
                            "allow_null": True, "type": "DateTimeField", "source": name,
                            "validators": [], "default": "empty",
                        })
                # M1 adds read-only booking projections. Pin each exact extension
                # independently, including the nested shift in an offer, and
                # retain the original hashes for every legacy field.
                method_field = {
                    "required": False, "read_only": True, "write_only": False,
                    "allow_null": False, "type": "SerializerMethodField",
                    "source": "*", "validators": [], "default": "empty",
                }
                # Decision 29 adds the canonical read-only cover/swap timing
                # projection. Pin the extension and retain all original field
                # keys and hashes, including the write contract.
                if qualified == "shifts.WorkerShiftRequestSerializer":
                    self.assertEqual(actual["fields"].pop("request_timing", None), method_field)
                if qualified in ("shifts.MyShiftSerializer", "shifts.ShiftSerializer"):
                    self.assertEqual(actual["fields"].pop("booking_changes", None), method_field)
                if qualified == "shifts.ShiftOfferSerializer":
                    for name in ("booked_occurrences", "reduced_date_proposal", "booking_requirements"):
                        self.assertEqual(actual["fields"].pop(name, None), method_field)
                    self.assertEqual(actual["fields"]["shift_detail"]["fields"].pop("booking_changes", None),
                                     method_field)
                if qualified in ('shifts.ShiftSerializer', 'shifts.ShiftOfferSerializer'):
                    posting_fields = actual['fields'] if qualified == 'shifts.ShiftSerializer' else actual['fields']['shift_detail']['fields']
                    self.assertEqual(posting_fields.pop('posting_state', None), method_field)
                    # Pharmacy-scoped widening controls are a read-only projection;
                    # the original direct and nested contracts remain pinned.
                    self.assertEqual(posting_fields.pop('widening_notice_choices', None), method_field)
                    # Approved recruitment and regional-audience policy adds
                    # these exact fields to both direct and nested shifts.
                    # Preserve every historical field and hash below.
                    self.assertEqual(posting_fields.pop('recruitment_entitlement', None), method_field)
                    self.assertEqual(posting_fields.pop('escalation_region', None), {
                        'required': False, 'read_only': False, 'write_only': False,
                        'allow_null': False, 'type': 'CharField', 'source': 'escalation_region',
                        'max_length': '255', 'allow_blank': 'True', 'default': 'empty',
                        'validators': ['MaxLengthValidator', 'ProhibitNullCharactersValidator',
                                       'ProhibitSurrogateCharactersValidator'],
                    })
                    self.assertEqual(posting_fields.pop('escalate_to_region', None), {
                        'required': False, 'read_only': False, 'write_only': False,
                        'allow_null': True, 'type': 'DateTimeField', 'source': 'escalate_to_region',
                        'validators': [], 'default': 'empty',
                    })
                    visibility_choices = posting_fields['visibility']['choices']
                    self.assertEqual(visibility_choices, [
                        ['FULL_PART_TIME', 'Full/Part Time Pharmacy Members'],
                        ['LOCUM_CASUAL', 'Locum/Casual Pharmacy Members'],
                        ['OWNER_CHAIN', 'Owner Chain'],
                        ['REGION', 'Organization Region'],
                        ['ORG_CHAIN', 'Organization Chain'],
                        ['PLATFORM', 'Platform (Public)'],
                    ])
                    visibility_choices.remove(['REGION', 'Organization Region'])
                # Optional proprietor confirmation adds the existing business
                # phone to the nested pharmacy projection. Pin this extension
                # explicitly; every original serializer hash remains unchanged.
                if qualified in ("shifts.MyShiftSerializer", "shifts.ShiftSerializer", "shifts.ShiftOfferSerializer"):
                    shift_fields = (actual["fields"]["shift_detail"]["fields"]
                                    if qualified == "shifts.ShiftOfferSerializer" else actual["fields"])
                    self.assertEqual(shift_fields["pharmacy_detail"]["fields"].pop("phone", None), {
                        "required": False, "read_only": False, "write_only": False,
                        "allow_null": False, "type": "CharField", "source": "marketplace_business_phone",
                        "max_length": "32", "allow_blank": "True", "default": "empty",
                        "validators": ["MaxLengthValidator", "ProhibitNullCharactersValidator",
                                       "ProhibitSurrogateCharactersValidator"],
                    })
                # GM-08-Q09 exposes the optional roster plan read-only through
                # each existing slot projection. Pin every nested extension;
                # keep the original hashes and all legacy write fields intact.
                planned_break_paths = {
                    "shifts.ShiftSlotSerializer": ("fields",),
                    "shifts.OpenShiftSerializer": ("fields", "slots", "child", "fields"),
                    "shifts.ShiftCounterOfferSerializer": ("fields", "slots", "child", "fields", "slot", "fields"),
                    "shifts.ShiftCounterOfferSlotSerializer": ("fields", "slot", "fields"),
                    "shifts.ShiftOfferSerializer": ("fields", "slot_detail", "fields"),
                }
                if qualified in planned_break_paths:
                    slot_fields = actual
                    for key in planned_break_paths[qualified]:
                        slot_fields = slot_fields[key]
                    self.assertEqual(slot_fields.pop("planned_breaks", None), {
                        "required": False, "read_only": True, "write_only": False,
                        "allow_null": False, "type": "JSONField", "source": "planned_breaks",
                        "validators": [], "default": "empty",
                    })
                self.assertEqual(sorted(actual["fields"]), contract["fields"])
                digest = hashlib.sha256(json.dumps(actual, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
                self.assertEqual(digest, contract["sha256"], "Review any intentional field-contract change explicitly.")

    def test_public_exports_are_the_defining_classes_not_wrappers(self):
        report = json.loads((ROOT.parent / "docs/architecture/SERIALIZER_SPLIT_REVIEW.json").read_text(encoding="utf-8"))
        for qualified, record in report["definitions"].items():
            with self.subTest(definition=qualified):
                domain, name = qualified.split(".")
                public = importlib.import_module(f"{domain}.serializers")
                implementation = importlib.import_module(record["module"])
                self.assertIs(getattr(public, name), getattr(implementation, name))
                self.assertIn(name, public.__all__)

    def test_implementations_do_not_import_back_through_public_facades(self):
        for domain in ("shifts", "pharmacy_hub"):
            for path in (ROOT / domain / "serialization").glob("*.py"):
                tree = ast.parse(path.read_text(encoding="utf-8"))
                for node in ast.walk(tree):
                    if isinstance(node, ast.ImportFrom):
                        self.assertNotIn(node.module, ("shifts.serializers", "pharmacy_hub.serializers"), str(path))
                        self.assertFalse(node.level >= 2 and node.module == "serializers", str(path))

    def test_historical_shift_logger_is_retained(self):
        from shifts.serialization.offers import logger
        self.assertEqual(logger.name, "shifts.serializers")
