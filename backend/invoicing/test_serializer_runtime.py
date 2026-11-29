"""DRF conditional uniqueness still permits manual lines without client provenance."""
from django.test import SimpleTestCase
from invoicing.serializers import InvoiceLineItemSerializer


class InvoiceManualLineRuntimeTests(SimpleTestCase):
    def test_manual_line_omits_read_only_source_assignment(self):
        for category in ('ProfessionalServices', 'Transportation', 'Superannuation'):
            with self.subTest(category=category):
                serializer = InvoiceLineItemSerializer(data={
                    'description': 'Manual services', 'category_code': category,
                    'unit': 'Hours', 'quantity': '3.00', 'unit_price': '90.00',
                })
                self.assertTrue(serializer.is_valid(), serializer.errors)
                self.assertNotIn('source_assignment', serializer.validated_data)

    def test_client_cannot_claim_generated_assignment_provenance(self):
        serializer = InvoiceLineItemSerializer(data={
            'description': 'Manual services', 'category_code': 'ProfessionalServices',
            'unit': 'Hours', 'quantity': '3.00', 'unit_price': '90.00',
            'source_assignment': 123,
        })
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertNotIn('source_assignment', serializer.validated_data)
