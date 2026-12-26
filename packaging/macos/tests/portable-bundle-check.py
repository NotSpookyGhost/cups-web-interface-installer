"""Check the two frontend bundles are genuinely distinct and lean."""
from pathlib import Path
root=Path(__file__).resolve().parents[3]/'internal'/'web'
full=root/'dist'
portable=root/'portable-dist'
def bytes_total(p):return sum(f.stat().st_size for f in p.rglob('*') if f.is_file())
a,b=bytes_total(full),bytes_total(portable)
assert a>0 and b>0 and b<a*0.65,(a,b)
js=b''.join(f.read_bytes() for f in portable.glob('assets/*.js'))
for required in [b'Select a printer',b'Test print',b'Quick-deploy presets']:
    assert required in js,required
for absent in [b'Logs & Diagnostics',b'Add print queue',b'Server Settings',b'Select all visible print queues',b'What each queue gets']:
    assert absent not in js,absent
assert not list(portable.rglob('*.woff*'))
print(f'Portable frontend {b:,} bytes vs full {a:,} bytes ({100*(1-b/a):.1f}% smaller).')
