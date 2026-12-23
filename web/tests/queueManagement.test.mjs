import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shownName, queuesShowingName, deriveQueueName, uniqueQueueName } from '../src/utils/queueName.ts';
import { parseDeviceURI, buildDeviceURI } from '../src/utils/deviceUri.ts';
import { summarizeIssues, matchesIssueFilter } from '../src/utils/queueIssues.ts';
import { readFileSync } from 'node:fs';

test('shown queue names fall back and colliding user names are warned without renaming source', () => {
  const queues = [{name:'Office1',info:' Office '},{name:'Office2',info:'office'},{name:'Office3',info:''}];
  assert.equal(shownName(queues[0]),'Office');
  assert.equal(shownName(queues[2]),'Office3');
  assert.deepEqual(queuesShowingName('OFFICE',queues).map(q=>q.name),['Office1','Office2']);
  assert.equal(deriveQueueName('Canon Office 1'),'CanonOffice1');
  assert.equal(uniqueQueueName('Office1',['office1','Office12']),'Office13');
});

test('split and rebuild supported URIs without silently discarding custom paths or credentials', () => {
  for (const uri of ['socket://192.168.0.20:9100','ipps://[2001:db8::1]:443/ipp/print','lpd://print.local/raw','smb://user:pass@host/queue','ipp://host:631/ipp/print?option=x','usb://Canon/model']) {
    assert.equal(buildDeviceURI(parseDeviceURI(uri)),uri);
  }
  assert.equal(parseDeviceURI('ipp://host:631/ipp/print?option=x').protocol,'custom');
  assert.equal(parseDeviceURI('socket://192.168.0.20:9100').protocol,'socket');
});

test('summary and filters count the same distinct queues and correctly prioritize errors', () => {
  const printers = [
    {name:'A',state:'idle',alerts:['media-jam','paper-jam']},
    {name:'B',state:'stopped',alerts:['paused','none']},
    {name:'C',state:'idle',alerts:['paper-jam','toner-low-warning']},
    {name:'D',state:'idle',alerts:[]},
  ];
  const summary=summarizeIssues(printers);
  assert.equal(summary.queuesWithIssues,3);
  assert.equal(summary.kinds[0].issue.key,'alert:Paper jam');
  assert.equal(summary.kinds[0].count,2);
  for(const {issue,count} of summary.kinds) assert.equal(printers.filter(p=>matchesIssueFilter(p,{key:issue.key,description:''})).length,count);
  assert.equal(printers.filter(p=>matchesIssueFilter(p,{key:null,description:''})).length,3);
});

test('all three defaults entry points retain the dedicated on-demand editor', () => {
  const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
  assert.match(app,/onDefaultOptions=\{openDefaults\}/);
  assert.match(app,/onConfigureCreated=\{\(printer\) => \{\s*openDefaults\(printer\)/);
  assert.match(app,/onEditCopy=\{\(copy\) => \{\s*openDefaults\(copy\)/);
  assert.doesNotMatch(app,/setConfigModalTab\('preferences'\)/);
});
