import { describe, it, expect, vi } from 'vitest';
import useShellAskDoor from '../hooks/useShellAskDoor.jsx';
import ShellAskFields from '../components/shell/ShellAskFields.jsx';

vi.mock('../components/shell/ShellAskFields.jsx', () => ({ default: () => null }));

const DOOR = [
  'askLocked', 'askBlocked', 'askUpsellOpen', 'askUpsellId', 'askUpsellRootRef', 'askTriggerRef', 'onAskTriggerKeyDown',
  'toggleAskUpsell', 'closeAskUpsell', 'isForeignDialogOpen',
];
const CONTENT = ['askViewSpec', 'askPickActions', 'askPlanActions'];
const FIELDS = [
  'askEntry', 'askDockEntry', 'askEntryKind', 'askSurface', 'askFieldWidth', 'askSheetShown', 'askDockShown',
  'openAskSheet', 'openAskDock',
];
const named = (names) => Object.fromEntries(names.map((name) => [name, { name }]));
const input = named([...DOOR, ...CONTENT, ...FIELDS]);
const pick = (names) => Object.fromEntries(names.map((name) => [name, input[name]]));

describe('useShellAskDoor', () => {
  it('gathers what the Ask surfaces share and what their content reads', () => {
    const { askDoor, askContent } = useShellAskDoor(input);
    expect(askDoor).toStrictEqual(pick(DOOR));
    expect(askContent).toStrictEqual(pick(CONTENT));
  });

  it('builds the Ask field with that door and everything that places it', () => {
    const { askDoor, askFields } = useShellAskDoor(input);
    expect(askFields.type).toBe(ShellAskFields);
    expect(askFields.props).toStrictEqual({ askDoor, ...pick(FIELDS) });
  });
});
