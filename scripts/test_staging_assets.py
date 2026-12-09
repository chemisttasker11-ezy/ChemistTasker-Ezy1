"""Verify real staging/Vite Nginx compression through an isolated Docker proxy."""
import gzip
import http.client
import json
import os
import re
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
import uuid


class StagingGatewayConfigurationTests(unittest.TestCase):
    def test_error_origins_match_fixed_staging_clients(self):
        root = Path(__file__).resolve().parents[1]
        config = (root / 'nginx/staging.conf').read_text()
        compose = (root / 'docker-compose.staging.yml').read_text()
        allowed = re.search(r'^\s*CORS_ALLOWED_ORIGINS:\s*"([^"]+)"', compose, re.MULTILINE)
        self.assertIsNotNone(allowed)
        # The first entry is the configurable same-origin public URL.
        fixed = allowed.group(1).split(',')[1:]
        policy = config.split('map $http_origin $staging_error_trusted_origin {', 1)[1].split('}', 1)[0]
        origins = re.findall(r'^\s+.*?\s+"(https?://[^"]+)";', policy, re.MULTILINE)
        self.assertCountEqual(origins, fixed)
        self.assertIn('default "";', policy)


class StagingGatewayErrorTests(unittest.TestCase):
    HOSTINGER = 'https://grassy-gray-flamingo-32.hostingersite.com'
    TRUSTED = (HOSTINGER, 'http://localhost:3000', 'http://localhost:5173')
    UNTRUSTED = ('https://untrusted.example', 'null', HOSTINGER + '.example',
                 'https://grassy-gray-flamingo-32Xhostingersite.com')
    UPSTREAM_CONF = '''
server {
    listen 8000;
    location = /api/ { return 444; }
    location = /api/v1/outage { return 444; }
    location = /ws/outage { return 444; }
    location = /health/outage { return 444; }
    location = /media/outage { return 444; }
    location = /api/v1/upstream-unavailable {
        default_type application/json;
        add_header Retry-After 120 always;
        add_header Access-Control-Allow-Origin "https://grassy-gray-flamingo-32.hostingersite.com" always;
        add_header Access-Control-Allow-Credentials true always;
        add_header Vary Origin always;
        add_header Cache-Control "private, no-store" always;
        return 503 '{"detail":"application unavailable"}';
    }
    location = /api/v1/upstream-no-retry {
        default_type application/json;
        return 503 '{"detail":"application unavailable"}';
    }
    location = /api/v1/upstream-bad-gateway {
        default_type application/json;
        return 502 '{"detail":"application bad gateway"}';
    }
    location = /api/v1/upstream-too-large {
        default_type application/json;
        return 413 '{"detail":"application upload limit"}';
    }
    location / {
        default_type application/json;
        return 200 '{"status":"healthy"}';
    }
}
'''

    @staticmethod
    def request(port, path, *, method='GET', headers=None, body=None):
        client = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
        try:
            client.request(method, path, body=body, headers=headers or {})
            response = client.getresponse()
            return response.status, response.headers, response.read()
        finally:
            client.close()

    def assert_security_headers(self, headers):
        self.assertEqual(headers.get('Server'), 'nginx')
        self.assertIn('max-age=31536000', headers.get('Strict-Transport-Security', ''))
        self.assertEqual(headers.get('X-Frame-Options'), 'DENY')
        self.assertEqual(headers.get('X-Content-Type-Options'), 'nosniff')
        self.assertEqual(headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin')
        self.assertEqual(headers.get('X-Robots-Tag'), 'noindex, nofollow')

    def assert_gateway_errors(self, port):
        for path, method, accept in (
            ('/', 'GET', 'text/html,application/xhtml+xml'),
            ('/dashboard/owner', 'GET', 'application/json, text/html;q=0.1'),
            ('/login', 'POST', 'text/html'),
        ):
            with self.subTest(path=path, method=method):
                status, headers, body = self.request(port, path, method=method, headers={'Accept': accept})
                self.assertEqual(status, 503)
                self.assertTrue(headers.get('Content-Type').startswith('text/html'))
                self.assertIn(b'Try again</a>', body)
                self.assertEqual(headers.get_all('Retry-After'), ['30'])
                self.assertEqual(headers.get('Cache-Control'), 'no-store')
                self.assert_security_headers(headers)
        for path, accept in (
            ('/', 'application/json'), ('/', 'text/html;q=0, application/json'),
            ('/', 'application/json, text/html; q=0.000'), ('/', 'text/htmlx'),
            ('/api/v1/outage', 'text/html'), ('/%61pi/v1/outage', 'text/html'),
            ('/api/hub/outage', 'text/html'), ('/api/', 'text/html'),
            ('/ws/outage', 'text/html'), ('/health/outage', 'text/html'),
            ('/media/outage', 'text/html'), ('/js/missing.js', 'text/html'),
            ('/_next/missing.js', 'text/html'),
        ):
            with self.subTest(path=path, accept=accept):
                status, headers, body = self.request(port, path, headers={'Accept': accept})
                self.assertEqual(status, 503)
                self.assertEqual(headers.get('Content-Type'), 'application/json')
                self.assertEqual(json.loads(body)['code'], 'service_unavailable')
                self.assertEqual(headers.get_all('Retry-After'), ['30'])
                self.assertEqual(headers.get('Cache-Control'), 'no-store')
                self.assert_security_headers(headers)
        for origin in (*self.TRUSTED, *self.UNTRUSTED, None):
            with self.subTest(origin=origin):
                request_headers = {'Accept': 'application/json'}
                if origin is not None:
                    request_headers['Origin'] = origin
                expected = [origin] if origin in self.TRUSTED else None
                status, headers, body = self.request(port, '/api/v1/outage', headers=request_headers)
                self.assertEqual(status, 503)
                self.assertEqual(headers.get_all('Access-Control-Allow-Origin'), expected)
                self.assertEqual(headers.get_all('Access-Control-Allow-Credentials'), ['true'] if expected else None)
                self.assertEqual(headers.get_all('Access-Control-Expose-Headers'), ['Retry-After'] if expected else None)
                self.assertIn('Origin', headers.get('Vary', ''))
                self.assertIn('Accept', headers.get('Vary', ''))
                self.assert_security_headers(headers)
                # Reject before sending the declared body, exactly as an Expect: 100-continue client.
                oversized = dict(request_headers, **{'Content-Length': str(25 * 1024 * 1024 + 1),
                                                     'Expect': '100-continue', 'Connection': 'close'})
                status, headers, body = self.request(port, '/api/v1/healthy', method='POST', headers=oversized)
                self.assertEqual(status, 413)
                self.assertEqual(headers.get('Content-Type'), 'application/json')
                self.assertEqual(json.loads(body)['code'], 'payload_too_large')
                self.assertEqual(headers.get_all('Access-Control-Allow-Origin'), expected)
                self.assertEqual(headers.get_all('Access-Control-Allow-Credentials'), ['true'] if expected else None)
                self.assertIsNone(headers.get('Retry-After'))
                self.assertIsNone(headers.get('Access-Control-Expose-Headers'))
                self.assertIn('Origin', headers.get('Vary', ''))
                self.assertEqual(headers.get('Cache-Control'), 'no-store')
                self.assert_security_headers(headers)
        for path, expected_location in (('/admin', '/admin/'), ('/api', '/api/')):
            with self.subTest(path=path):
                status, headers, body = self.request(port, path, headers={'Accept': 'text/html'})
                self.assertEqual(status, 301)
                self.assertEqual(headers.get('Location'), expected_location)
                self.assertIsNone(headers.get('Retry-After'))
        for path in ('/__ct_unavailable', '/__ct_unavailable_json', '/__ct_payload_too_large'):
            with self.subTest(path=path):
                status, headers, body = self.request(port, path, headers={'Origin': self.HOSTINGER})
                self.assertEqual(status, 404)
                self.assertIsNone(headers.get('Access-Control-Allow-Origin'))
                self.assertIsNone(headers.get('Retry-After'))
        status, headers, body = self.request(port, '/api/v1/upstream-unavailable', headers={'Origin': self.HOSTINGER})
        self.assertEqual(status, 503)
        self.assertEqual(json.loads(body), {'detail': 'application unavailable'})
        self.assertEqual(headers.get_all('Retry-After'), ['120'])
        self.assertEqual(headers.get_all('Access-Control-Allow-Origin'), [self.HOSTINGER])
        self.assertEqual(headers.get_all('Access-Control-Allow-Credentials'), ['true'])
        self.assertEqual(headers.get_all('Vary'), ['Origin'])
        self.assertEqual(headers.get_all('Cache-Control'), ['private, no-store'])
        self.assert_security_headers(headers)
        for path, expected_status, detail in (
            ('/api/v1/upstream-no-retry', 503, 'application unavailable'),
            ('/api/v1/upstream-bad-gateway', 502, 'application bad gateway'),
            ('/api/v1/upstream-too-large', 413, 'application upload limit'),
        ):
            with self.subTest(path=path):
                status, headers, body = self.request(port, path, headers={'Origin': self.HOSTINGER})
                self.assertEqual(status, expected_status)
                self.assertEqual(json.loads(body), {'detail': detail})
                self.assertIsNone(headers.get('Retry-After'))
                self.assertIsNone(headers.get('Access-Control-Allow-Origin'))
                self.assertIsNone(headers.get('Cache-Control'))
        status, headers, body = self.request(port, '/api/v1/healthy', method='POST', body=b'{}',
                                             headers={'Origin': self.HOSTINGER})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {'status': 'healthy'})
        self.assertIsNone(headers.get('Retry-After'))
        self.assertIsNone(headers.get('Access-Control-Allow-Origin'))
        self.assertIsNone(headers.get('Cache-Control'))

    def test_gateway_error_responses(self):
        root = Path(__file__).resolve().parents[1]
        match = re.search(r'^    image:\s*(nginx:\S+)\s*$', (root / 'docker-compose.staging.yml').read_text(), re.MULTILINE)
        self.assertIsNotNone(match)
        image = match.group(1)
        with tempfile.TemporaryDirectory() as directory:
            stub = Path(directory) / 'upstream.conf'
            stub.write_text(self.UPSTREAM_CONF)
            name = 'ct-staging-error-test-' + uuid.uuid4().hex[:10]
            try:
                subprocess.run(['docker', 'run', '-d', '--name', name, '--memory', '128m',
                                '--cpus', '0.5', '--pids-limit', '64',
                                '--add-host', 'web:127.0.0.1', '--add-host', 'frontend:127.0.0.1',
                                '--add-host', 'landing:127.0.0.1', '-p', '127.0.0.1::8080',
                                '--mount', f'type=bind,source={root / "nginx/staging.conf"},target=/etc/nginx/conf.d/default.conf,readonly',
                                '--mount', f'type=bind,source={stub},target=/etc/nginx/conf.d/test-upstream.conf,readonly',
                                image], check=True, stdout=subprocess.DEVNULL)
                port = int(subprocess.check_output(['docker', 'inspect', '-f',
                    '{{(index (index .NetworkSettings.Ports "8080/tcp") 0).HostPort}}', name], text=True).strip())
                for attempt in range(30):
                    try:
                        status, _, _ = self.request(port, '/api/v1/healthy')
                        if status == 200:
                            break
                    except (ConnectionError, OSError):
                        pass
                    if attempt == 29:
                        self.fail('Isolated gateway and upstream did not become ready')
                    time.sleep(.2)
                self.assert_gateway_errors(port)
            finally:
                subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


class StagingAssetProxyTests(unittest.TestCase):
    def test_gateway_negotiates_gzip_for_vite_javascript(self):
        root=Path(__file__).resolve().parents[1]
        # Exercise the same pinned gateway image as the staging declaration.
        match=re.search(r'^    image:\s*(nginx:\S+)\s*$', (root/'docker-compose.staging.yml').read_text(), re.MULTILINE)
        self.assertIsNotNone(match, 'Staging must declare its NGINX image')
        image=match.group(1)
        with tempfile.TemporaryDirectory() as directory:
            html=Path(directory)
            html.chmod(0o755)  # Nginx workers must traverse the bind mount on Linux.
            (html/'js').mkdir()
            body=b'console.log("staging asset proxy regression");\n'*2000
            (html/'js/app.review.js').write_bytes(body)
            name='ct-staging-asset-test-'+uuid.uuid4().hex[:10]
            args=['docker','run','-d','--name',name,'--memory','128m','--cpus','0.5','--pids-limit','64',
                  '--add-host','frontend:127.0.0.1','--add-host','web:127.0.0.1','--add-host','landing:127.0.0.1',
                  '-p','127.0.0.1::8080',
                  '--mount',f'type=bind,source={root/"nginx/staging.conf"},target=/etc/nginx/conf.d/staging.conf,readonly',
                  '--mount',f'type=bind,source={root/"frontend_web/nginx-spa.conf"},target=/etc/nginx/conf.d/default.conf,readonly',
                  '--mount',f'type=bind,source={html},target=/usr/share/nginx/html,readonly',
                  image]
            try:
                subprocess.run(args,check=True,stdout=subprocess.DEVNULL)
                port=int(subprocess.check_output(['docker','inspect','-f',
                    '{{(index (index .NetworkSettings.Ports "8080/tcp") 0).HostPort}}',name],text=True).strip())
                for attempt in range(30):
                    try:
                        client=http.client.HTTPConnection('127.0.0.1',port,timeout=5)
                        self.addCleanup(client.close)
                        client.request('GET','/js/app.review.js',headers={'Accept-Encoding':'gzip'})
                        response=client.getresponse()
                        compressed=response.read()
                        break
                    except (ConnectionError,OSError):
                        if attempt==29: raise
                        time.sleep(.2)
                self.assertEqual(response.status,200)
                self.assertEqual(response.getheader('Content-Encoding'),'gzip')
                self.assertIn('Accept-Encoding',response.getheader('Vary',''))
                self.assertEqual(gzip.decompress(compressed),body)
                client.close()
                client=http.client.HTTPConnection('127.0.0.1',port,timeout=5)
                self.addCleanup(client.close)
                client.request('GET','/js/app.review.js',headers={'Accept-Encoding':'identity'})
                response=client.getresponse()
                self.assertEqual(response.status,200)
                self.assertIsNone(response.getheader('Content-Encoding'))
                self.assertEqual(response.read(),body)
                client.close()
            finally:
                subprocess.run(['docker','rm','-f',name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)


    def test_open_tab_assets_survive_replacement_and_html_is_not_cached(self):
        root = Path(__file__).resolve().parents[1]
        image = re.search(r'^    image:\s*(nginx:\S+)\s*$',
            (root/'docker-compose.staging.yml').read_text(), re.MULTILINE).group(1)
        with tempfile.TemporaryDirectory() as directory:
            work = Path(directory)
            work.chmod(0o755)
            old, current, archive = (work/name for name in ('old', 'current', 'archive'))
            for folder in (old, current, archive):
                folder.mkdir(mode=0o755)
                (folder/'js').mkdir()
                (folder/'dashboard-assets').mkdir()
            (old/'js/ChatPage.12345678.js').write_bytes(b'export default "old chat";')
            (old/'dashboard-assets/app.12345678.css').write_bytes(b'body{color:green}')
            (current/'js/app.87654321.js').write_bytes(b'console.log("current");')
            (current/'js/shared.12345678.js').write_bytes(b'export default "shared";')
            (current/'index.html').write_bytes(b'<html>current app entry</html>')
            startup = str(root/'frontend_web/40-retain-assets.sh')
            base = ['docker', 'run', '--network', 'none', '--user', f'{os.getuid()}:{os.getgid()}',
                    '--memory', '128m', '--cpus', '0.5',
                    '--pids-limit', '64', '--mount',
                    f'type=bind,source={archive},target=/var/cache/chemisttasker-assets',
                    '--mount', f'type=bind,source={startup},target=/retain.sh,readonly']
            def retain(source, allow_empty=False):
                approval = ["-e", "STAGING_ALLOW_EMPTY_FRONTEND_ARCHIVE=1"] if allow_empty else []
                return subprocess.run([*base, *approval, '--rm', '--entrypoint', '/bin/sh', '--mount',
                    f'type=bind,source={source},target=/usr/share/nginx/html,readonly',
                    image, '/retain.sh'], capture_output=True, text=True)
            self.assertNotEqual(retain(old).returncode, 0, 'An unseeded existing install must fail closed')
            result = retain(old, allow_empty=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertFalse((archive/'index.html').exists())
            expired = archive/'js/expired.12345678.js'
            expired.write_bytes(b'expired')
            active = archive/'js/shared.12345678.js'
            active.write_bytes((current/'js/shared.12345678.js').read_bytes())
            long_ago = time.time()-40*86400
            os.utime(expired, (long_ago, long_ago))
            os.utime(active, (long_ago, long_ago))
            for prior in (archive/'js/ChatPage.12345678.js', archive/'dashboard-assets/app.12345678.css'):
                os.utime(prior, (long_ago, long_ago))
            seeded = archive/'js/seeded.12345678.js'
            seeded.write_bytes(b'imported from old image')
            os.utime(seeded, (0, 0))
            # Simulate first adoption from a tar archive with epoch-zero file mtimes.
            (archive/'.active-assets').unlink()
            self.assertEqual(retain(old).returncode, 0)
            self.assertTrue(seeded.exists())
            # Then simulate a previous active release which ran for forty days.
            for prior in (archive/'js/ChatPage.12345678.js', archive/'dashboard-assets/app.12345678.css'):
                os.utime(prior, (long_ago, long_ago))
            os.utime(expired, (long_ago, long_ago))
            result = retain(current)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertFalse(expired.exists())
            self.assertTrue(active.exists(), 'A current asset must be refreshed before pruning')
            # A hash-name collision must fail closed, without overwriting earlier content.
            (old/'js/shared.12345678.js').write_bytes(b'different bytes at same hash')
            result = retain(old)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(active.read_bytes(), b'export default "shared";')
            name = 'ct-retained-asset-test-'+uuid.uuid4().hex[:10]
            try:
                subprocess.run(['docker', 'run', '-d', '--name', name, '--memory', '128m',
                    '--cpus', '0.5', '--pids-limit', '64', '-p', '127.0.0.1::80',
                    '--mount', f'type=bind,source={current},target=/usr/share/nginx/html,readonly',
                    '--mount', f'type=bind,source={archive},target=/var/cache/chemisttasker-assets,readonly',
                    '--mount', f'type=bind,source={root/"frontend_web/nginx-spa.conf"},target=/etc/nginx/conf.d/default.conf,readonly',
                    image], check=True, stdout=subprocess.DEVNULL)
                port = int(subprocess.check_output(['docker', 'inspect', '-f',
                    '{{(index (index .NetworkSettings.Ports "80/tcp") 0).HostPort}}', name], text=True).strip())
                for attempt in range(30):
                    try:
                        client = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
                        client.request('GET', '/dashboard/pharmacist/chat')
                        response = client.getresponse()
                        self.assertEqual(response.status, 200)
                        self.assertEqual(response.getheader('Cache-Control'), 'no-store')
                        self.assertEqual(response.read(), (current/'index.html').read_bytes())
                        client.close()
                        break
                    except (ConnectionError, OSError):
                        if attempt == 29: raise
                        time.sleep(.2)
                for path, content in [('/js/ChatPage.12345678.js', b'export default "old chat";'),
                    ('/dashboard-assets/app.12345678.css', b'body{color:green}'),
                    ('/js/app.87654321.js', b'console.log("current");')]:
                    client = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
                    try:
                        client.request('GET', path)
                        response = client.getresponse()
                        self.assertEqual(response.status, 200, path)
                        self.assertIn('immutable', response.getheader('Cache-Control', ''))
                        self.assertEqual(response.read(), content, path)
                    finally:
                        client.close()
                client = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
                try:
                    client.request('GET', '/js/unknown.12345678.js')
                    response = client.getresponse()
                    self.assertEqual(response.status, 404)
                    self.assertNotIn('immutable', response.getheader('Cache-Control', ''))
                    response.read()
                finally:
                    client.close()
            finally:
                subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


if __name__=='__main__':
    unittest.main()
