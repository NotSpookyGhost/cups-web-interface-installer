import type { PrinterOption } from '../types/cups';

export const defaultTabs = [
  { id: 'quick', label: 'Quick Setup', description: 'The defaults most print jobs use.' },
  { id: 'paper', label: 'Paper & Trays', description: 'Choose the paper size, media and input tray.' },
  { id: 'quality', label: 'Quality', description: 'Set colour, resolution and toner preferences.' },
  { id: 'finishing', label: 'Finishing', description: 'Choose output and finishing options exposed by this queue.' },
  { id: 'advanced', label: 'Advanced', description: 'Find driver-specific options by name or keyword.' },
] as const;

export type DefaultsTab = typeof defaultTabs[number]['id'];
type OptionSection = Exclude<DefaultsTab, 'quick'>;
type QuickRole = 'size' | 'source' | 'colour' | 'sides';
const quickOrder: QuickRole[] = ['size', 'source', 'colour', 'sides'];
const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

function quickRole(option: PrinterOption): QuickRole | undefined {
  const key = compact(option.key);
  const label = compact(option.display_name);
  if (['pagesize', 'mediasize', 'papersize', 'media'].includes(key) || ['papersize', 'mediasize'].includes(label)) return 'size';
  if (['inputslot', 'inputtray', 'mediasource', 'papersource', 'papertray', 'cnfeedtray', 'cnpapersource'].includes(key) ||
      ['papersource', 'mediasource', 'inputtray', 'inputslot', 'feedtray'].includes(label)) return 'source';
  if (['colormodel', 'colormode', 'printcolormode', 'cncolormode', 'colourmode', 'outputmode'].includes(key) &&
      (key !== 'outputmode' || /colo[u]?r|gr[ae]y|mono/i.test(option.display_name + ' ' + option.choices.map(c => c.name).join(' ')))) return 'colour';
  if (['colormode', 'colourmode', 'printincolor', 'printincolour'].includes(label)) return 'colour';
  if (['duplex', 'sides', 'cnduplex', 'twosided', 'brduplex', 'cnprintstyle', 'printstyle', 'cnprintside', 'cnprintsides', 'printsides'].includes(key) ||
      ['2sidedprinting', 'twosidedprinting', 'duplexprinting', '2sided', 'twosided', 'printsides', 'printstyle', 'sides', 'duplex'].includes(label)) return 'sides';
}

export function optionSection(option: PrinterOption): OptionSection {
  const role = quickRole(option);
  const terms = compact(option.key) + ' ' + compact(option.display_name);
  if (role === 'size' || role === 'source' || /pagesize|pageregion|papersize|mediatype|papertype|paperweight|feedtray|inputtray|bypass|paperfeed/.test(terms)) return 'paper';
  if (role === 'sides' || /stapl|punch|booklet|folding|foldtype|outputbin|outputtray|outputdestination|collat|offsetstack|binding|finish/.test(terms)) return 'finishing';
  if (role === 'colour' || /resolution|quality|tonersav|draftmode|econo|density|halftone|printcolor|printcolour|brightness|contrast|smoothing/.test(terms)) return 'quality';
  return 'advanced';
}

export function optionsForTab(options: PrinterOption[], tab: DefaultsTab, query = '') {
  if (tab === 'quick') {
    return quickOrder.flatMap((role) => {
      const option = options.find((item) => item.choices.length > 0 && quickRole(item) === role);
      return option ? [option] : [];
    });
  }
  const search = query.trim().toLowerCase();
  if (tab === 'advanced' && search) {
    return options.filter(o => [o.key, o.display_name, ...o.choices.flatMap(c => [c.name, c.label])]
      .some(value => value.toLowerCase().includes(search)));
  }
  return options.filter(o => optionSection(o) === tab);
}

export function optionValue(option: PrinterOption) {
  return option.driver_default || option.current_value || option.default_value || option.choices.find(choice => choice.is_default)?.name || '';
}

export function booleanChoices(option: PrinterOption) {
  if (option.choices.length !== 2) return undefined;
  const off = option.choices.find(c => ['false', 'off', 'disabled', 'no'].includes(c.name.toLowerCase()));
  const on = option.choices.find(c => ['true', 'on', 'enabled', 'yes'].includes(c.name.toLowerCase()));
  return off && on ? { off, on } : undefined;
}

export function selectableChoice(option: PrinterOption, value: string) {
  // Bare CUPS "Custom" is a marker, not a measured size or valid typed value.
  return !['custom', '_custom'].includes(value.toLowerCase()) && option.choices.some(choice => choice.name === value);
}

export function changedDefaults(options: PrinterOption[], saved: Record<string, string>, draft: Record<string, string>, useQueueDefaults: ReadonlySet<string> = new Set()) {
  return Object.fromEntries(options.flatMap(option => {
    const key = option.key;
    const value = draft[key];
    return typeof value === 'string' && (value !== saved[key] || (useQueueDefaults.has(key) && !!option.driver_default && !!option.current_value && option.current_value !== option.driver_default)) && selectableChoice(option, value) ? [[key, value]] : [];
  })) as Record<string, string>;
}
