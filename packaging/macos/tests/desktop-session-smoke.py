from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from subprocess import Popen, PIPE
import json, os, select, socket, sys, tempfile
server = Path(sys.argv[1]).resolve()
def exercise(home):
    a,b=socket.socketpair()
    proc=Popen([server,'-desktop-session','-mock'],stdin=b,stdout=b,stderr=PIPE,
        env={**os.environ,'HOME':home})
    b.close()
    try:
        assert select.select([a],[],[],4)[0]
        raw=b''
        while not raw.endswith(b'\n'):
            raw+=a.recv(256)
        target=urlsplit(raw.decode().strip())
        token=parse_qs(target.query)['token'][0]
        assert target.hostname=='127.0.0.1' and target.port != 6310 and len(token)==32
        def request(path, method='GET', body=None, signed=True):
            c=HTTPConnection(target.hostname,target.port,timeout=4)
            headers={'X-CUPS-WebUI-Token':token,'X-Requested-With':'CUPS-WebUI'} if signed else {}
            if body is not None: headers['Content-Type']='application/json'
            c.request(method,path,body=json.dumps(body) if body is not None else None,headers=headers)
            r=c.getresponse(); data=r.read(); c.close(); return r.status,data
        assert request('/')[0]==200
        assert request('/api/v1/printers',signed=False)[0]==401
        opts='/api/v1/printers/Office_LaserJet_Pro/options'
        def size():
            code,raw=request(opts)
            assert code==200
            return next(o['current_value'] for o in json.loads(raw)['general'] if o['key']=='PageSize')
        assert size()=='Letter'
        assert request(opts,'PUT',{'options':{'PageSize':'A4'}})[0]==200
        assert size()=='A4'
        assert request('/api/v1/system/launchagent','POST',{'start_at_login':True})[0]==403
        assert request('/api/v1/system/launchagent','POST',{'start_at_login':False})[0]==403
        assert not json.loads(request('/api/v1/system/launchagent')[1])['supported']
        assert not (Path(home)/'.cups-webui'/'session.json').exists()
        assert not (Path(home)/'Library'/'LaunchAgents').exists()
        a.close()
        assert proc.wait(timeout=6)==0
        with socket.socket() as check:
            assert check.connect_ex((target.hostname,target.port)) != 0
        stderr=proc.stderr.read().decode()
        assert token not in stderr
        return token
    finally:
        a.close()
        if proc.poll() is None:
            proc.kill(); proc.wait()
with tempfile.TemporaryDirectory() as home:
    assert exercise(home) != exercise(home)
print('PASS: embedded UI, auth, mock save/readback, auto-start blocked, no persistent session, fresh token, owned control socket closes all listeners.')
