import { describe, it, expect, vi } from 'vitest';
import buildShellAskDoor from '../components/shell/shellAskDoor.jsx';
import ShellAskFields from '../components/shell/ShellAskFields.jsx';
import { ASK_FIELD_WIDTH, ASK_VIEW } from '../utils/shellTables.js';

vi.mock('../components/shell/ShellAskFields.jsx', () => ({ default: () => null }));

const DOOR = [
  'askLocked', 'askBlocked', 'askUpsellOpen', 'askUpsellId', 'askUpsellRootRef', 'askTriggerRef', 'onAskTriggerKeyDown',
  'toggleAskUpsell', 'closeAskUpsell', 'isForeignDialogOpen',
];
const CONTENT = ['askPickActions', 'askPlanActions'];
const FIELDS = [
  'askEntry', 'askDockEntry', 'askEntryKind', 'askSheetShown', 'askDockShown', 'openAskSheet', 'openAskDock',
];
const named = (names) => Object.fromEntries(names.map((name) => [name, { name }]));
const input = { ...named([...DOOR, ...CONTENT, ...FIELDS]), askSurface: 'wide', mapOpen: false };
const pick = (names) => Object.fromEntries(names.map((name) => [name, input[name]]));

describe('buildShellAskDoor', () => {
  it('gathers what the Ask surfaces share and what their content reads', () => {
    const { askDoor, askContent } = buildShellAskDoor(input);
    expect(askDoor).toStrictEqual(pick(DOOR));
    expect(askContent).toStrictEqual({ askViewSpec: ASK_VIEW.plan, ...pick(CONTENT) });
  });

  it('builds the Ask field with that door and everything that places it', () => {
    const { askDoor, askFields } = buildShellAskDoor(input);
    expect(askFields.type).toBe(ShellAskFields);
    expect(askFields.props).toStrictEqual({
      askDoor, askSurface: 'wide', askFieldWidth: ASK_FIELD_WIDTH.wide, ...pick(FIELDS),
    });
  });

  it("asks about the map while the view is open, and falls back to the standard width for an unknown band", () => {
    const { askContent, askFields } = buildShellAskDoor({ ...input, mapOpen: true, askSurface: 'phone' });

    expect(askContent.askViewSpec).toBe(ASK_VIEW.map);
    expect(askFields.props.askFieldWidth).toBe(260);
  });
});
