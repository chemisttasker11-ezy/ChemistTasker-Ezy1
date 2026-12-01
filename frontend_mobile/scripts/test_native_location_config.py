"""Keep the installed GPS flow observable without overriding location safeguards."""
from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[2]
FLOW = ROOT / 'frontend_mobile/.maestro/native-location-attendance.yaml'
MOCKED = 'Your device reported a simulated location[.] Use a genuine location fix or the kiosk[.]'
COMPLETED = 'Clock-out recorded[.] Your attendance history has been updated[.]'
FINAL = ('- assertVisible:\n    id: "location-clock-outcome"\n'
         f'    text: "{COMPLETED}|{MOCKED}"\n')


def require_flow(flow):
    assert flow.startswith('appId: com.chemisttasker.app\n---\n')
    for forbidden in ('optional:', 'retry:', 'repeat:', 'runScript:', 'evalScript:', 'clearState',
                      'clearKeychain', 'launchApp', 'request:', 'mocked: false'):
        assert forbidden not in flow, f'Location safeguard bypass is forbidden: {forbidden}'
    commands = re.findall(r'^\s*- ([A-Za-z]+)(?::|\s*$)', flow, re.MULTILINE)
    assert set(commands) <= {'setPermissions', 'setLocation', 'openLink', 'runFlow', 'extendedWaitUntil',
        'scrollUntilVisible', 'assertVisible', 'tapOn', 'takeScreenshot'}
    assert flow.count('- setLocation:\n    latitude: -27.4698\n    longitude: 153.0251\n') == 1
    assert flow.count('- setPermissions:\n    permissions:\n      location: __NATIVE_LOCATION_PERMISSION__\n') == 1
    assert flow.count('- runFlow:') == 4, 'Only the OS link, two explicit sensor outcomes and opposite-action confirmation may branch.'
    assert flow.count('when:\n') == 4
    assert flow.count('id: "location-clock-confirm"') == 1
    assert 'location-history-__NATIVE_LOCATION_HISTORY__' in flow
    assert 'attendance/location?assignment_id=__NATIVE_LOCATION_ASSIGNMENT__' in flow
    assert flow.endswith(FINAL), 'A mocked refusal or completed canonical clock pair is mandatory.'
    for screenshot in ('screen-synthetic-booking', 'seeded-non-gps-history', 'mocked-refusal-negative-evidence',
                       'simulator-clocked-in', 'simulator-clocked-out', 'simulator-canonical-history'):
        assert flow.count(f'takeScreenshot: native-location-{screenshot}') == 1
    assert flow.count('text: "Clock in with location"\n') == 2
    assert flow.count('text: "Clock out with location"\n') == 1


class NativeLocationConfigurationTests(unittest.TestCase):
    def test_actual_flow_requires_synthetic_history_and_an_explicit_sensor_outcome(self):
        require_flow(FLOW.read_text())

    def test_missing_outcome_screenshot_and_script_bypasses_are_rejected(self):
        flow = FLOW.read_text()
        for altered in (flow.removesuffix(FINAL),
                        flow.replace('- takeScreenshot: native-location-mocked-refusal-negative-evidence', ''),
                        flow.replace('- setLocation:', '- runScript: bypass.js\n- setLocation:'),
                        flow.replace('- tapOn:', '- tapOn:\n    optional: true', 1)):
            with self.subTest(altered=altered[-90:]), self.assertRaises(AssertionError):
                require_flow(altered)


if __name__ == '__main__':
    unittest.main()
