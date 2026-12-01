"""Preserve the C verification boundary and real account-return journey.

These are structural acceptance contracts, not a Maestro/device substitute.
Only the Python standard library is needed before CI installs dependencies.
"""
import ast
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / '.github/workflows/native_mobile_acceptance.yml'
FLOW = ROOT / 'frontend_mobile/.maestro/package-c-acceptance.yaml'
FIXTURE = ROOT / 'backend/testing/package_c_native_fixture.py'
IOS_PHASE_RUN = ('python frontend_mobile/scripts/run_ios_native_acceptance.py "$SIM_UDID" '
                 '/tmp/native-acceptance.yaml /tmp/package-c-acceptance.yaml /tmp/ios-native-acceptance')


def constants():
    return {node.targets[0].id: ast.literal_eval(node.value)
            for node in ast.parse(FIXTURE.read_text()).body
            if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)}


def require_workflow_boundary(workflow):
    """Do not let legitimate invoice writes contaminate C's unchanged-money proof."""
    assert '- runFlow: /tmp/invoice-acceptance.yaml' not in workflow
    android, ios = workflow.split('\n  ios-native:\n', 1)
    for body, device in ((android, 'ANDROID_SERIAL'), (ios, 'SIM_UDID')):
        assert body.count('seed_package_c_native(user, Pharmacy.objects.order_by(\'pk\').first())') == 1
        assert body.count('- runFlow: /tmp/package-c-acceptance.yaml') == 1
        journey = (IOS_PHASE_RUN if device == 'SIM_UDID'
                   else f'maestro --device "${device}" test /tmp/native-acceptance.yaml')
        expected = [
            journey,
            'from testing.package_c_native_fixture import verify_package_c_native; verify_package_c_native()',
            f'maestro --device "${device}" test /tmp/invoice-acceptance.yaml',
            'from testing.invoice_acceptance_fixture import verify_invoice_work; verify_invoice_work()',
        ]
        assert all(body.count(value) == 1 for value in expected), 'A required native verifier or journey is missing.'
        positions = [body.index(value) for value in expected]
        assert positions == sorted(positions), 'C money verification must precede the unchanged invoice journey.'
        assert '/tmp/package-c-native-baseline.json' in body
    assert ios.index('test /tmp/invoice-acceptance.yaml') < ios.index('xcodebuild test-without-building')
    assert 'maestro --device "$SIM_UDID" test /tmp/native-acceptance.yaml' not in ios
    assert 'run_ios_native_acceptance.py' not in android
    phase_tests = 'run: python -m unittest discover -s frontend_mobile/scripts -p test_ios_native_acceptance.py -v'
    assert ios.count(phase_tests) == 1
    assert ios.index('python -m pip install -r backend/requirements.txt') < ios.index(phase_tests) < ios.index(IOS_PHASE_RUN)
    for receipt in ('manifest.json', 'transitions.jsonl', 'simctl-privacy-help.txt'):
        assert f'/tmp/ios-native-acceptance/{receipt}' in ios


def require_ios_password_enrollment(flow):
    normalized = '\n'.join(line.strip() for line in flow.splitlines()
                           if line.strip() and not line.lstrip().startswith('#'))
    sequence = '\n'.join((
        '- tapOn: "Sign in"', '- runFlow:', 'when:', 'platform: iOS', 'commands:',
        '- extendedWaitUntil:', 'visible: "^Use device authentication for this account[?]$"',
        'timeout: 30000', '- tapOn: "^Not now$"', '- extendedWaitUntil:',
        'notVisible: "^Use device authentication for this account[?]$"', 'timeout: 30000',
        '- extendedWaitUntil:',
    ))
    assert normalized.count(sequence) == 2, 'Both fresh iOS password logins must resolve enrollment before observing the destination.'


def require_ios_input_observations(flow):
    normalized = '\n'.join(line.strip() for line in flow.splitlines()
                           if line.strip() and not line.lstrip().startswith('#'))
    email_focus = '\n'.join((
        '- runFlow:', 'when:', 'platform: iOS', 'commands:',
        '- tapOn:', 'id: "login-email-input(-focused)?"',
        '- assertVisible:', 'id: "login-email-input-focused"',
        '- runFlow:', 'when:', 'platform: Android', 'commands:', '- tapOn: "Email"',
        '- eraseText: 200', '- inputText:',
    ))
    assert normalized.count(email_focus) == 2, 'Both account logins must focus the native email input before clearing or typing.'
    fixture = constants()
    for email, password in ((fixture['REFEREE_EMAIL'], 'NativeReferee1234'),
                            (fixture['WORKER_EMAIL'], 'NativeSmoke1234')):
        password_focus = '\n'.join((
            f'- inputText: "{email}"',
            '- runFlow:', 'when:', 'platform: iOS', 'commands:',
            '- assertVisible:', 'id: "login-email-input-focused"', f'text: "{email.replace(".", "[.]")}"',
            '- pressKey: Enter',
            '- assertVisible:', 'id: "login-password-input-focused"',
            '- assertNotVisible:', 'id: "login-email-input-focused"',
            '- runFlow:', 'when:', 'platform: Android', 'commands:', '- tapOn: "Password"',
            '- eraseText: 200', f'- inputText: "{password}"',
        ))
        assert password_focus in normalized, 'Observe entered email and native Next focus before clearing or typing a password.'
    assert 'focused: true' not in normalized, 'XCUI hasFocus cannot replace native keyboard-focus observations on iOS.'


def require_account_and_calendar_flow(flow):
    require_ios_password_enrollment(flow)
    require_ios_input_observations(flow)
    fixture = constants()
    request = fixture['REQUEST_ID']
    assert f'frontendmobile://referee/questionnaire/{request}' in flow
    assert f'frontendmobile://onboarding/referee-reject/{request}' in flow
    assert f'frontendmobile://booking-cancellations/{fixture["CASE_ID"]}' in flow
    assert '- tapOn: "Sign out and use invited account"' in flow
    invited = flow.index(f'- inputText: "{fixture["REFEREE_EMAIL"]}"')
    signin = flow.index('- tapOn: "Sign in"', invited)
    returned = f'id: "referee-questionnaire-{request}"'
    assert returned in flow[signin:], 'The exact login-return UUID is not observed.'
    observed = flow.index(returned, signin)
    assert '- openLink:' not in flow[signin:observed], 'A deep link bypasses the canonical login return.'
    assert f'- assertNotVisible: "{fixture["CANDIDATE_NAME"]}"' in flow[:invited]
    assert '- tapOn: "Confirm decline"' in flow[observed:]
    assert '- assertVisible: "Your response has been recorded. Thank you."' in flow[observed:]
    assert '- assertNotVisible: ".*Native C original case reason.*"' in flow[observed:]
    assert '- assertNotVisible: ".*Native C dispute review.*"' in flow[observed:]
    assert 'frontendmobile://pharmacist/more' in flow[observed:]
    restored = flow.index(f'- inputText: "{fixture["WORKER_EMAIL"]}"', observed)
    assert 'visible: "Administering pharmacy. Current: Native Pharmacy B"' in flow[restored:]
    assert flow.rfind('visible: "Switch workspace. Current: Pharmacist"') > restored

    deny = '- setPermissions:\n    permissions:\n      calendar: deny'
    allow = '- setPermissions:\n    permissions:\n      calendar: allow'
    assert flow.count(deny) == 1 and flow.count(allow) == 1
    denied = flow.index(deny)
    granted = flow.index(allow)
    assert denied < granted < invited
    assert 'frontendmobile://personal-calendar' in flow[denied:granted]
    assert 'id: "personal-calendar-save"\n    enabled: false' in flow[denied:granted]
    assert 'id: "personal-calendar-save"\n    enabled: true' in flow[granted:invited]
    no_calendar_error = '- assertNotVisible:\n    id: "personal-calendar-screen-error"'
    assert no_calendar_error in flow[denied:granted], 'Permission denial must not hide a device-module failure.'
    assert no_calendar_error in flow[granted:invited], 'Granted permission alone does not prove calendars were enumerated.'
    observed_healthy = no_calendar_error + '\n- assertVisible:\n    id: "personal-calendar-screen"'
    assert flow.count(observed_healthy) == 3, 'The native platform must positively expose each settled screen marker.'
    assert 'text: "Calendars to import"' in flow[granted:invited]
    assert '- launchApp' not in flow[denied:granted], 'Default grants would undo the permission denial.'
    assert not re.search(r'- tapOn:\s*\n\s+id: "personal-calendar-save"', flow), 'This journey must not create calendar consent.'
    for forbidden in ('- clearState', '- clearKeychain', '- evalScript', '- runScript'):
        assert forbidden not in flow, 'Use the real logout/login and route controls.'


class PackageCNativeConfigurationTests(unittest.TestCase):
    def test_current_journey_preserves_account_calendar_and_money_boundaries(self):
        require_workflow_boundary(WORKFLOW.read_text())
        require_account_and_calendar_flow(FLOW.read_text())

    def test_either_account_login_cannot_lose_credential_focus_observations(self):
        flow = FLOW.read_text()
        for field in ('email', 'password'):
            old = ('      - assertVisible:\n'
                   f'          id: "login-{field}-input-focused"\n')
            for changed in (flow.replace(old, '', 1), ''.join(flow.rsplit(old, 1))):
                with self.subTest(field=field), self.assertRaises(AssertionError):
                    require_account_and_calendar_flow(changed)

    def test_both_logins_require_email_blur_and_reject_xcui_hasfocus(self):
        flow = FLOW.read_text()
        variants = (
            ('      - assertNotVisible:\n          id: "login-email-input-focused"\n', ''),
            ('      - assertVisible:\n          id: "login-email-input-focused"\n',
             '      - assertVisible:\n          id: "login-email-input"\n          focused: true\n'),
        )
        for old, new in variants:
            for changed in (flow.replace(old, new, 1), new.join(flow.rsplit(old, 1))):
                with self.subTest(replacement=new), self.assertRaises(AssertionError):
                    require_account_and_calendar_flow(changed)

    def test_either_account_login_cannot_replace_next_with_the_failed_label_tap(self):
        flow = FLOW.read_text()
        old = '      - pressKey: Enter\n'
        new = '      - tapOn: "Password"\n'
        for changed in (flow.replace(old, new, 1), new.join(flow.rsplit(old, 1))):
            with self.assertRaises(AssertionError):
                require_account_and_calendar_flow(changed)

    def test_either_ios_password_login_cannot_skip_enrollment_observation(self):
        flow = FLOW.read_text()
        for predicate in ('visible', 'notVisible'):
            old = ('      - extendedWaitUntil:\n'
                   f'          {predicate}: "^Use device authentication for this account[?]$"\n'
                   '          timeout: 30000\n')
            for changed in (flow.replace(old, '', 1), ''.join(flow.rsplit(old, 1))):
                with self.subTest(predicate=predicate), self.assertRaises(AssertionError):
                    require_account_and_calendar_flow(changed)

    def test_either_password_login_cannot_optionalize_decline_or_target_android(self):
        flow = FLOW.read_text()
        variants = (
            ('      - tapOn: "^Not now$"\n',
             '      - tapOn:\n          text: "^Not now$"\n          optional: true\n'),
            ('      platform: iOS\n    commands:\n      - extendedWaitUntil:\n',
             '      platform: Android\n    commands:\n      - extendedWaitUntil:\n'),
        )
        for old, new in variants:
            for changed in (flow.replace(old, new, 1), new.join(flow.rsplit(old, 1))):
                with self.subTest(replacement=new), self.assertRaises(AssertionError):
                    require_account_and_calendar_flow(changed)

    def test_missing_server_verifier_is_rejected(self):
        workflow = WORKFLOW.read_text()
        verifier = 'from testing.package_c_native_fixture import verify_package_c_native; verify_package_c_native()'
        for changed in (workflow.replace(verifier, '', 1), ''.join(workflow.rsplit(verifier, 1))):
            with self.assertRaises(AssertionError):
                require_workflow_boundary(changed)

    def test_invoice_before_financial_fingerprint_comparison_is_rejected(self):
        workflow = WORKFLOW.read_text()
        android, ios = workflow.split('\n  ios-native:\n', 1)
        for index, (body, device) in enumerate(((android, 'ANDROID_SERIAL'), (ios, 'SIM_UDID'))):
            invoice = f'          maestro --device "${device}" test /tmp/invoice-acceptance.yaml\n'
            changed = body.replace(invoice, '', 1).replace(
                '          python backend/manage.py shell -c "from testing.package_c_native_fixture',
                invoice + '          python backend/manage.py shell -c "from testing.package_c_native_fixture', 1)
            parts = [android, ios]
            parts[index] = changed
            with self.subTest(device=device), self.assertRaises(AssertionError):
                require_workflow_boundary('\n  ios-native:\n'.join(parts))

    def test_ios_cannot_bypass_checked_phases_or_lose_runtime_receipts(self):
        workflow = WORKFLOW.read_text()
        variants = [workflow.replace(IOS_PHASE_RUN, 'maestro --device "$SIM_UDID" test /tmp/native-acceptance.yaml')]
        variants.extend(workflow.replace(f'/tmp/ios-native-acceptance/{receipt}', '')
                        for receipt in ('manifest.json', 'transitions.jsonl', 'simctl-privacy-help.txt'))
        for changed in variants:
            with self.assertRaises(AssertionError):
                require_workflow_boundary(changed)

    def test_missing_exact_uuid_return_assertion_is_rejected(self):
        flow = FLOW.read_text().replace(f'id: "referee-questionnaire-{constants()["REQUEST_ID"]}"', 'id: "generic-reference-screen"')
        with self.assertRaises(AssertionError):
            require_account_and_calendar_flow(flow)

    def test_deep_link_bypass_after_invited_login_is_rejected(self):
        flow = FLOW.read_text().replace(
            '# This exact UUID must come from canonical login return, with no intervening deep link.',
            f'- openLink: "frontendmobile://referee/questionnaire/{constants()["REQUEST_ID"]}"')
        with self.assertRaises(AssertionError):
            require_account_and_calendar_flow(flow)

    def test_permission_reset_or_unintended_consent_is_rejected(self):
        flow = FLOW.read_text()
        for changed in (
                flow.replace('      calendar: deny', '      calendar: deny\n- launchApp', 1),
                flow + '\n- tapOn:\n    id: "personal-calendar-save"\n'):
            with self.subTest(changed=changed[-70:]), self.assertRaises(AssertionError):
                require_account_and_calendar_flow(changed)

    def test_calendar_module_error_cannot_be_ignored_after_permission_is_granted(self):
        flow = FLOW.read_text().replace('- assertNotVisible:\n    id: "personal-calendar-screen-error"\n', '')
        with self.assertRaises(AssertionError):
            require_account_and_calendar_flow(flow)

    def test_native_container_marker_cannot_be_assumed_without_positive_observation(self):
        flow = FLOW.read_text().replace('- assertVisible:\n    id: "personal-calendar-screen"\n', '')
        with self.assertRaises(AssertionError):
            require_account_and_calendar_flow(flow)

    def test_observation_ids_are_on_actual_controls_and_never_contain_signed_tokens(self):
        referee = (ROOT / 'frontend_mobile/features/referees/RefereeScreen.tsx').read_text()
        self.assertIn('testID={refereeUsesAccount(token) ? `referee-${mode}-${token}` : undefined}', referee)
        calendar = (ROOT / 'frontend_mobile/features/personalCalendar/PersonalCalendarScreen.tsx').read_text()
        for name in ('import', 'allow-access', 'save', 'status', 'error'):
            self.assertIn(f'testID="personal-calendar-{name}"', calendar)
        cancellation = (ROOT / 'frontend_mobile/features/cancellations/BookingCancellationsScreen.tsx').read_text()
        for name in ('status', 'dispute', 'action-title', 'action-message', 'action-evidence', 'action-confirm'):
            self.assertIn(f'testID={{`cancellation-{name}-${{item.id}}`}}', cancellation)


if __name__ == '__main__':
    unittest.main()
