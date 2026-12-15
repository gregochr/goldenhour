import PropTypes from 'prop-types';
import { describe, it, expect, vi, afterEach } from 'vitest';

const area = { id: 'x', kind: 1, name: 2, regionName: 3, aliases: 'x', locationIds: 'y' };

// What PropTypes reports for wrong values (the first bad field of each nested shape) and for no props at all.
const badProps = (AreasSection, P) => ({
  AreasSection: [AreasSection, { locations: [{ id: 'x', name: 1, enabled: 'y' }] }],
  AreasHeader: [P.AreasHeader, { loadError: 1, busy: 'x', onAdd: 1 }],
  UncoveredLine: [P.UncoveredLine, { uncovered: [{ name: 1, regionName: 2 }] }],
  NameFields: [P.NameFields, { prefix: 1, subRegion: 'x', nameText: 1, aliasText: 2, onNameChange: 1, onAliasChange: 2 }],
  CreateForm: [P.CreateForm, { nameText: 1, aliasText: 2, onNameChange: 1, onAliasChange: 2, error: { message: 1 }, busy: 'x', onCancel: 1, onCreate: 2 }],
  AreaSummary: [P.AreaSummary, { area, editing: 'x', busy: 'y', onToggleEdit: 1, onAskDelete: 2 }],
  DeleteConfirm: [P.DeleteConfirm, { area, busy: 'y', error: { message: 1 }, onKeep: 1, onConfirm: 2 }],
  SubRegionMembers: [P.SubRegionMembers, { area, locationNames: {} }],
  MemberPicker: [P.MemberPicker, { area, members: [], memberFilter: 1, onFilterChange: 1, shownLocations: [{ id: 'x', name: 1, enabled: 'y' }], onToggle: 2 }],
  AreaEditor: [P.AreaEditor, { area, busy: 'x', nameText: 1, aliasText: 2, onNameChange: 1, onAliasChange: 2, onSaveNames: 3, namesSaved: 'x', membersSaved: 'y', onSaveMembers: 4, error: { message: 1 }, locationNames: {}, members: [], memberFilter: 1, onFilterChange: 5, shownLocations: 'x', onToggle: 6 }],
  AreaRow: [P.AreaRow, { area, busy: 'x', editing: 'y', confirming: 'z', failure: { key: 1, message: 2 }, saved: 3, fields: { nameText: 1, aliasText: 2, onNameChange: 3, onAliasChange: 4 }, picker: { locationNames: {}, members: [], memberFilter: 1, onFilterChange: 2, shownLocations: 'x', onToggle: 3 }, actions: { onClose: 1, onEdit: 2, onAskDelete: 3, onKeep: 4, onDelete: 5, onSaveNames: 6, onSaveMembers: 7 } }],
});

const EXPECTED = {
  AreasSection: {
    bad: [
      "Warning: Failed prop type: Invalid prop `locations[0].id` of type `string` supplied to `AreasSection`, expected `number`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `locations` is marked as required in `AreasSectionEmpty`, but its value is `undefined`.",
    ],
  },
  AreasHeader: {
    bad: [
      "Warning: Failed prop type: Invalid prop `loadError` of type `number` supplied to `AreasHeader`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `busy` of type `string` supplied to `AreasHeader`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `onAdd` of type `number` supplied to `AreasHeader`, expected `function`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `loadError` is marked as required in `AreasHeaderEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `busy` is marked as required in `AreasHeaderEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onAdd` is marked as required in `AreasHeaderEmpty`, but its value is `undefined`.",
    ],
  },
  UncoveredLine: {
    bad: [
      "Warning: Failed prop type: Invalid prop `uncovered[0].name` of type `number` supplied to `UncoveredLine`, expected `string`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `uncovered` is marked as required in `UncoveredLineEmpty`, but its value is `undefined`.",
    ],
  },
  NameFields: {
    bad: [
      "Warning: Failed prop type: Invalid prop `prefix` of type `number` supplied to `NameFields`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `subRegion` of type `string` supplied to `NameFields`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `nameText` of type `number` supplied to `NameFields`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `aliasText` of type `number` supplied to `NameFields`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `onNameChange` of type `number` supplied to `NameFields`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onAliasChange` of type `number` supplied to `NameFields`, expected `function`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `prefix` is marked as required in `NameFieldsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `nameText` is marked as required in `NameFieldsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `aliasText` is marked as required in `NameFieldsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onNameChange` is marked as required in `NameFieldsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onAliasChange` is marked as required in `NameFieldsEmpty`, but its value is `undefined`.",
    ],
  },
  CreateForm: {
    bad: [
      "Warning: Failed prop type: Invalid prop `nameText` of type `number` supplied to `CreateForm`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `aliasText` of type `number` supplied to `CreateForm`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `onNameChange` of type `number` supplied to `CreateForm`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onAliasChange` of type `number` supplied to `CreateForm`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `error.message` of type `number` supplied to `CreateForm`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `busy` of type `string` supplied to `CreateForm`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `onCancel` of type `number` supplied to `CreateForm`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onCreate` of type `number` supplied to `CreateForm`, expected `function`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `nameText` is marked as required in `CreateFormEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `aliasText` is marked as required in `CreateFormEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onNameChange` is marked as required in `CreateFormEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onAliasChange` is marked as required in `CreateFormEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `busy` is marked as required in `CreateFormEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onCancel` is marked as required in `CreateFormEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onCreate` is marked as required in `CreateFormEmpty`, but its value is `undefined`.",
    ],
  },
  AreaSummary: {
    bad: [
      "Warning: Failed prop type: Invalid prop `area.id` of type `string` supplied to `AreaSummary`, expected `number`.",
      "Warning: Failed prop type: Invalid prop `editing` of type `string` supplied to `AreaSummary`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `busy` of type `string` supplied to `AreaSummary`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `onToggleEdit` of type `number` supplied to `AreaSummary`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onAskDelete` of type `number` supplied to `AreaSummary`, expected `function`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `area` is marked as required in `AreaSummaryEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `editing` is marked as required in `AreaSummaryEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `busy` is marked as required in `AreaSummaryEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onToggleEdit` is marked as required in `AreaSummaryEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onAskDelete` is marked as required in `AreaSummaryEmpty`, but its value is `undefined`.",
    ],
  },
  DeleteConfirm: {
    bad: [
      "Warning: Failed prop type: Invalid prop `area.id` of type `string` supplied to `DeleteConfirm`, expected `number`.",
      "Warning: Failed prop type: Invalid prop `busy` of type `string` supplied to `DeleteConfirm`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `error.message` of type `number` supplied to `DeleteConfirm`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `onKeep` of type `number` supplied to `DeleteConfirm`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onConfirm` of type `number` supplied to `DeleteConfirm`, expected `function`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `area` is marked as required in `DeleteConfirmEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `busy` is marked as required in `DeleteConfirmEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onKeep` is marked as required in `DeleteConfirmEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onConfirm` is marked as required in `DeleteConfirmEmpty`, but its value is `undefined`.",
    ],
  },
  SubRegionMembers: {
    bad: [
      "Warning: Failed prop type: Invalid prop `area.id` of type `string` supplied to `SubRegionMembers`, expected `number`.",
      "Warning: Failed prop type: Invalid prop `locationNames` of type `Object` supplied to `SubRegionMembers`, expected instance of `Map`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `area` is marked as required in `SubRegionMembersEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `locationNames` is marked as required in `SubRegionMembersEmpty`, but its value is `undefined`.",
    ],
  },
  MemberPicker: {
    bad: [
      "Warning: Failed prop type: Invalid prop `area.id` of type `string` supplied to `MemberPicker`, expected `number`.",
      "Warning: Failed prop type: Invalid prop `members` of type `Array` supplied to `MemberPicker`, expected instance of `Set`.",
      "Warning: Failed prop type: Invalid prop `memberFilter` of type `number` supplied to `MemberPicker`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `onFilterChange` of type `number` supplied to `MemberPicker`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `shownLocations[0].id` of type `string` supplied to `MemberPicker`, expected `number`.",
      "Warning: Failed prop type: Invalid prop `onToggle` of type `number` supplied to `MemberPicker`, expected `function`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `area` is marked as required in `MemberPickerEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `members` is marked as required in `MemberPickerEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `memberFilter` is marked as required in `MemberPickerEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onFilterChange` is marked as required in `MemberPickerEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `shownLocations` is marked as required in `MemberPickerEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onToggle` is marked as required in `MemberPickerEmpty`, but its value is `undefined`.",
    ],
  },
  AreaEditor: {
    bad: [
      "Warning: Failed prop type: Invalid prop `area.id` of type `string` supplied to `AreaEditor`, expected `number`.",
      "Warning: Failed prop type: Invalid prop `busy` of type `string` supplied to `AreaEditor`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `nameText` of type `number` supplied to `AreaEditor`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `aliasText` of type `number` supplied to `AreaEditor`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `onNameChange` of type `number` supplied to `AreaEditor`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onAliasChange` of type `number` supplied to `AreaEditor`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onSaveNames` of type `number` supplied to `AreaEditor`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `namesSaved` of type `string` supplied to `AreaEditor`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `membersSaved` of type `string` supplied to `AreaEditor`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `onSaveMembers` of type `number` supplied to `AreaEditor`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `error.message` of type `number` supplied to `AreaEditor`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `locationNames` of type `Object` supplied to `AreaEditor`, expected instance of `Map`.",
      "Warning: Failed prop type: Invalid prop `members` of type `Array` supplied to `AreaEditor`, expected instance of `Set`.",
      "Warning: Failed prop type: Invalid prop `memberFilter` of type `number` supplied to `AreaEditor`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `onFilterChange` of type `number` supplied to `AreaEditor`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `shownLocations` of type `string` supplied to `AreaEditor`, expected an array.",
      "Warning: Failed prop type: Invalid prop `onToggle` of type `number` supplied to `AreaEditor`, expected `function`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `area` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `busy` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `nameText` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `aliasText` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onNameChange` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onAliasChange` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onSaveNames` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `namesSaved` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `membersSaved` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onSaveMembers` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `locationNames` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `members` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `memberFilter` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onFilterChange` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `shownLocations` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onToggle` is marked as required in `AreaEditorEmpty`, but its value is `undefined`.",
    ],
  },
  AreaRow: {
    bad: [
      "Warning: Failed prop type: Invalid prop `area.id` of type `string` supplied to `AreaRow`, expected `number`.",
      "Warning: Failed prop type: Invalid prop `busy` of type `string` supplied to `AreaRow`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `editing` of type `string` supplied to `AreaRow`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `confirming` of type `string` supplied to `AreaRow`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `failure.key` of type `number` supplied to `AreaRow`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `saved` of type `number` supplied to `AreaRow`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `fields.nameText` of type `number` supplied to `AreaRow`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `picker.locationNames` of type `Object` supplied to `AreaRow`, expected instance of `Map`.",
      "Warning: Failed prop type: Invalid prop `actions.onClose` of type `number` supplied to `AreaRow`, expected `function`.",
    ],
    empty: [
      "Warning: Failed prop type: The prop `area` is marked as required in `AreaRowEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `busy` is marked as required in `AreaRowEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `editing` is marked as required in `AreaRowEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `confirming` is marked as required in `AreaRowEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `fields` is marked as required in `AreaRowEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `picker` is marked as required in `AreaRowEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `actions` is marked as required in `AreaRowEmpty`, but its value is `undefined`.",
    ],
  },
};

function reported(Component, props, label) {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  PropTypes.checkPropTypes(Component.propTypes, props, 'prop', label);
  const messages = spy.mock.calls.map((call) => call[0]);
  spy.mockRestore();
  return messages;
}

describe('Areas section prop contracts', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(Object.keys(EXPECTED))('%s reports exactly the wrong and the missing props', async (name) => {
    // A fresh load per case: the propTypes tables are built when the module is first evaluated, so only a
    // module loaded inside the test can see a changed table.
    vi.resetModules();
    const { default: AreasSection } = await import('../components/AreasSection.jsx');
    const P = await import('../components/AreasSectionParts.jsx');
    const [Component, props] = badProps(AreasSection, P)[name];
    expect(reported(Component, props, name)).toEqual(EXPECTED[name].bad);
    expect(reported(Component, {}, `${name}Empty`)).toEqual(EXPECTED[name].empty);
  });
});
