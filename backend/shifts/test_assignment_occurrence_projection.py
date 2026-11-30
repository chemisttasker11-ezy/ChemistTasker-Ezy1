"""The worker read projection and offline evidence share frozen accepted occurrence facts."""
from datetime import date, time
from types import SimpleNamespace

from django.test import SimpleTestCase
from shifts.occurrences import assignment_occurrence


class AssignmentOccurrenceProjectionTests(SimpleTestCase):
    def assignment(self):
        pharmacy = SimpleNamespace(timezone='Australia/Brisbane', state='QLD')
        return SimpleNamespace(pk=81, slot_date=date(2027, 1, 8),
            slot=SimpleNamespace(pk=23, id=23, date=date(2027, 1, 1), start_time=time(9), end_time=time(17)),
            shift=SimpleNamespace(pharmacy=pharmacy), source_offer=None, engagement_terms_snapshot={})

    def test_assignment_occurrence_has_original_identity_and_specific_date_not_template_date(self):
        result = assignment_occurrence(self.assignment())
        self.assertEqual(result, {'assignment_id': 81, 'slot_id': 23, 'date': '2027-01-08',
                                 'start_time': '09:00:00', 'end_time': '17:00:00', 'timezone': 'Australia/Brisbane'})

    def test_accepted_matching_snapshot_wins_over_offer_and_template(self):
        assignment = self.assignment()
        assignment.source_offer = SimpleNamespace(slot_id=23, offered_slot_date=date(2027, 1, 8),
                                                 offered_start_time=time(10), offered_end_time=time(18))
        assignment.engagement_terms_snapshot = {'occurrences': [
            {'slot_id': 23, 'date': '2027-01-01', 'start_time': '06:00'},
            {'slot_id': 23, 'date': '2027-01-08', 'start_time': '22:00', 'end_time': '06:00'},
        ]}
        self.assertEqual(assignment_occurrence(assignment)['start_time'], '22:00')
        self.assertEqual(assignment_occurrence(assignment)['end_time'], '06:00')

    def test_other_slot_or_occurrence_offer_cannot_replace_booked_times(self):
        assignment = self.assignment()
        for slot_id, work_date in ((24, date(2027, 1, 8)), (23, date(2027, 1, 9))):
            assignment.source_offer = SimpleNamespace(slot_id=slot_id, offered_slot_date=work_date,
                                                     offered_start_time=time(10), offered_end_time=time(18))
            self.assertEqual(assignment_occurrence(assignment)['start_time'], '09:00:00')
