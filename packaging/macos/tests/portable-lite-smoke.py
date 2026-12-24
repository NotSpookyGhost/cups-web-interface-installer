"""Portable binary checks: only the focused UI and API are available."""
from pathlib import Path
from subprocess import Popen, PIPE
from http.client import HTTPConnection
from urllib.parse import urlsplit, parse_qs
import json, socket, select, sys, tempfile, shutil, os
with tempfile.TemporaryDirectory() as tmp:
    app = Path(tmp)/'CUPS Web UI Portable.app'/'Contents'/'MacOS'/'cups-webui'
    app.parent.mkdir(parents=True)
    shutil.copy2(Path(sys.argv[1]), app)
    a,b=socket.socketpair()
    proc=Popen([app,'-desktop-session','-mock'],stdin=b,stdout=b,stderr=PIPE)
    b.close()
    try:
        assert select.select([a],[],[],5)[0]
        raw=b''
        while not raw.endswith(b'\n'):
            chunk=a.recv(256)
            assert chunk
            raw+=chunk
        url=urlsplit(raw.decode().strip())
        token=parse_qs(url.query)['token'][0]
        def req(path,method='GET',body=None):
            c=HTTPConnection(url.hostname,url.port,timeout=10)
            headers={'X-CUPS-WebUI-Token':token,'X-Requested-With':'CUPS-WebUI'}
            if body is not None: headers['Content-Type']='application/json'
            c.request(method,path,headers=headers,body=json.dumps(body) if body is not None else None)
            r=c.getresponse(); result=r.status,r.read();c.close();return result
        code,html=req('/')
        assert code==200 and b'<title>CUPS Web UI Portable</title>' in html
        import re
        js=re.search(rb'src="(/assets/[^"]+\.js)"',html).group(1).decode()
        code,asset=req(js)
        assert code==200 and b'Select a printer' in asset and b'Quick-deploy presets' in asset
        assert b'Logs & Diagnostics' not in asset and b'Add print queue' not in asset
        code,raw=req('/api/v1/printers')
        rows=json.loads(raw)
        assert code==200 and rows and all(set(row)=={'name','info','state'} for row in rows)
        for path,method in [('/api/v1/jobs','GET'),('/api/v1/drivers','GET'),('/api/v1/system/logs','GET'),('/api/v1/server/settings','GET'),('/api/v1/printers','POST'),('/api/v1/printers/Office_LaserJet_Pro','DELETE')]:
            assert req(path,method)[0]==403, path
        q='/api/v1/printers/Office_LaserJet_Pro'
        assert req(q+'/options')[0]==200
        assert req(q+'/options','PUT',{'options':{'PageSize':'A4'}})[0]==200
        assert req(q+'/builtin-presets/mono-simplex-letter/apply','POST')[0]==200
        code,data=req(q+'/test-page','POST')
        assert code==200 and json.loads(data)['job_id']
        a.close()
        assert proc.wait(timeout=6)==0
    finally:
        a.close()
        if proc.poll() is None: proc.kill();proc.wait()
print('PASS: standalone compact UI, minimal printer list, defaults, preset, mock test print, management operations refused.')
