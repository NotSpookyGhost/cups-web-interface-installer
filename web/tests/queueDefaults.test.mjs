import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optionSection, optionsForTab, optionValue, booleanChoices, changedDefaults } from '../src/utils/queueDefaults.ts';

const make = (key, display_name, names, current_value = names[0]) => ({
  key, display_name, current_value, default_value: names[0], group: 'general',
  choices: names.map(name => ({ name, label: name, is_default: name === names[0] })),
});
const options = [
  make('PageSize', 'Paper Size', ['Letter', 'A4', 'Custom']),
  make('InputSlot', 'Paper Source', ['Auto', 'Tray2']),
  make('ColorModel', 'Color Mode', ['Gray', 'Color']),
  make('Duplex', '2-Sided Printing', ['None', 'LongEdge']),
  make('CNPunch', 'Hole Punch', ['Off', 'On']),
  make('Resolution', 'Resolution', ['600dpi', '1200dpi']),
  make('VendorFeature', 'Vendor Feature', ['True', 'False']),
];
test('defaults are grouped; Quick Setup only includes available common options', () => {
  assert.deepEqual(optionsForTab(options, 'quick').map(x => x.key), ['PageSize', 'InputSlot', 'ColorModel', 'Duplex']);
  assert.deepEqual(optionsForTab([options[2]], 'quick'), [options[2]]);
  assert.deepEqual(options.map(optionSection), ['paper', 'paper', 'quality', 'finishing', 'finishing', 'quality', 'advanced']);
});
test('advanced search can match option names, keywords, or available values', () => {
  assert.deepEqual(optionsForTab(options, 'advanced'), [options[6]]);
  assert.deepEqual(optionsForTab(options, 'advanced', '1200'), [options[5]]);
  assert.deepEqual(optionsForTab(options, 'advanced', 'cnpunch'), [options[4]]);
  assert.deepEqual(optionsForTab(options, 'advanced', 'missing'), []);
});
test('saved values win; switches use explicit on/off choice pairs', () => {
  assert.equal(optionValue(make('PageSize', 'Paper Size', ['Letter', 'A4'], 'A4')), 'A4');
  assert.equal(booleanChoices(options[4]).on.name, 'On');
  assert.equal(booleanChoices(options[2]), undefined);
});
test('save payload excludes unchanged, unknown, and unsupported choices', () => {
  const saved = Object.fromEntries(options.map(o => [o.key, optionValue(o)]));
  const changes = changedDefaults(options, saved, {
    ...saved, PageSize: 'Custom', Duplex: 'LongEdge', ColorModel: 'Invalid', InstalledFinisher: 'True',
  });
  assert.deepEqual(changes, { Duplex: 'LongEdge' });
});

test('portable can explicitly align an unchanged queue setting without touching other overrides', () => {
  const rows = [{ ...options[0], driver_default: 'Letter', current_value: 'A4' },
    { ...options[2], driver_default: 'Gray', current_value: 'Color' }];
  const saved = Object.fromEntries(rows.map(o => [o.key, optionValue(o)]));
  assert.deepEqual(changedDefaults(rows, saved, saved), {});
  assert.deepEqual(changedDefaults(rows, saved, saved, new Set(['PageSize'])), { PageSize: 'Letter' });
});

test('Canon Print Style appears in Quick Setup and Finishing', () => {
  const canon = make('CNPrintStyle','Print Style',['1','2']);
  assert.equal(optionsForTab([canon],'quick')[0], canon);
  assert.equal(optionSection(canon),'finishing');
});
