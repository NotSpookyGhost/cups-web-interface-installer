"""Mock desktop sessions with distinct HOME directories and one portable app."""
from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import urlsplit, parse_qs, quote
from subprocess import Popen, PIPE
import json, os, select, shutil, socket, sys, tempfile

binary = Path(sys.argv[1]).resolve()
queue = '/api/v1/printers/Office_LaserJet_Pro'
preset = 'Office mono'
apply = f'{queue}/presets/{quote(preset)}/apply'

def exercise(executable, home, create):
    a, b = socket.socketpair()
    proc = Popen([executable, '-desktop-session', '-portable-presets', '-mock'],
                 stdin=b, stdout=b, stderr=PIPE, env={**os.environ, 'HOME': str(home)})
    b.close()
    try:
        assert select.select([a], [], [], 5)[0], 'No server handshake'
        raw = b''
        while not raw.endswith(b'\n'):
            part = a.recv(256)
            assert part, 'Server stopped before handshake'
            raw += part
        target = urlsplit(raw.decode().strip())
        token = parse_qs(target.query)['token'][0]
        def request(path, method='GET', body=None, auth=True):
            client = HTTPConnection(target.hostname, target.port, timeout=5)
            headers = {'X-CUPS-WebUI-Token': token, 'X-Requested-With': 'CUPS-WebUI'} if auth else {}
            if body is not None:
                headers['Content-Type'] = 'application/json'
            client.request(method, path, body=json.dumps(body) if body is not None else None, headers=headers)
            response = client.getresponse()
            data = json.loads(response.read())
            client.close()
            return response.status, data
        def values():
            status, data = request(queue+'/options')
            assert status == 200
            return {o['key']:o['current_value'] for o in data['general']}
        assert request('/api/v1/presets', auth=False)[0] == 401
        assert values()['PageSize'] == 'Letter'
        if create:
            assert request('/api/v1/presets') == (200, {'portable': True,'presets': []})
            status, data = request(queue+'/presets', 'POST', {'name': preset,'options':{'ColorModel':'Gray','PageSize':'A4'}})
            assert status == 201, data
            assert values()['PageSize'] == 'Letter', 'Creating preset modified printer'
        else:
            status, data = request('/api/v1/presets')
            assert status == 200 and data['presets'] == [{'name':preset,'options': {'ColorModel':'Gray','PageSize':'A4'}}]
            status, data = request(apply, 'POST')
            assert status == 200 and data['changed'] == 2, data
            assert values()['PageSize'] == 'A4' and values()['ColorModel'] == 'Gray'
        a.close()
        assert proc.wait(timeout=6) == 0
        assert not (home/'.cups-webui'/'presets.json').exists(), 'Portable presets leaked to the user profile'
    finally:
        a.close()
        if proc.poll() is None:
            proc.kill()
            proc.wait()
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    root.joinpath('USB').mkdir()
    executable = root/'USB'/'CUPS Web UI Portable.app'/'Contents'/'MacOS'/'cups-webui'
    executable.parent.mkdir(parents=True)
    shutil.copy2(binary, executable)
    for name, create in [('Mac-A', True), ('Mac-B', False)]:
        home = root/name
        home.mkdir()
        exercise(executable, home, create)
    data=json.loads((root/'USB'/'CUPS Web UI Presets.json').read_text())
    assert list(data)==['version','presets']
    assert data['presets']==[{'name':preset,'options':{'ColorModel':'Gray','PageSize':'A4'}}]
print('PASS: two isolated desktop sessions, USB preset persistence, no printer data or home-profile copy, single-click mock apply and verification.')
