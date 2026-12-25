import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import ModelSelectionView from '../components/ModelSelectionView.jsx';
import { getAvailableModels, setActiveModel } from '../api/modelsApi';
import { useAuth } from '../context/AuthContext.jsx';

vi.mock('../api/modelsApi', () => ({
  getAvailableModels: vi.fn(),
  setActiveModel: vi.fn(),
}));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: vi.fn() }));

const TABS = [
  'AURORA_EVALUATION', 'BATCH_NEAR_TERM', 'BATCH_FAR_TERM', 'BRIEFING_GLOSS', 'ASK', 'ASK_READY',
];
const ALL_MODELS = ['HAIKU', 'HAIKU_55', 'HAIKU_55_T', 'SONNET_55', 'OPUS'];
const DATA = {
  available: ALL_MODELS.map((name) => ({ name, version: 'v' })),
  configs: {
    AURORA_EVALUATION: 'HAIKU',
    BATCH_NEAR_TERM: 'SONNET_55',
    BATCH_FAR_TERM: 'HAIKU',
    BRIEFING_GLOSS: 'HAIKU_55',
    ASK: 'HAIKU',
    ASK_READY: 'HAIKU_55',
  },
  allowedByRunType: {
    AURORA_EVALUATION: ['HAIKU', 'HAIKU_55', 'SONNET_55', 'OPUS'],
    BRIEFING_GLOSS: ['HAIKU', 'HAIKU_55', 'OPUS'],
    ASK: ['HAIKU', 'HAIKU_55'],
    ASK_READY: ['HAIKU', 'HAIKU_55'],
  },
  tokenRates: { HAIKU: { inputUsdPerMtok: 1, outputUsdPerMtok: 5 } },
  gbpPerUsd: 0.8,
  costProfiles: {
    BATCH_NEAR_TERM: {
      windowDays: 30,
      runsPerDay: 12.4,
      callsPerRun: 1,
      measured: { SONNET_55: { usdPerCall: 2, usdPerDay: 30 } },
      estimates: { HAIKU: { usdPerCall: 0.005, usdPerDay: 0.05 } },
    },
  },
};

/** Lets the mount fetch and any pressed switch settle. */
const settle = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

const mount = async () => {
  render(<ModelSelectionView />);
  await settle();
};

const openTab = async (tab) => {
  await mount();
  fireEvent.click(screen.getByTestId(`config-tab-${tab}`));
};

/** The model names of the switch buttons on screen, in order. */
const cardModels = () => screen.queryAllByTestId(/^switch-/).map((b) => b.dataset.testid.split('-').at(-1));

describe('ModelSelectionView tabs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.location.hash = '';
    setActiveModel.mockReset();
    useAuth.mockReturnValue({ isAdmin: true });
    getAvailableModels.mockResolvedValue(DATA);
  });

  it('shows one tab per run type, each naming its active model', async () => {
    await mount();
    const labels = TABS.map((t) => screen.getByTestId(`config-tab-${t}`).textContent);
    expect(labels).toEqual([
      'Aurora(Haiku 4.5)',
      'Batch Near-Term(Sonnet 5.5)',
      'Batch Far-Term(Haiku 4.5)',
      'Briefing text(Haiku 5.5)',
      'Ask(Haiku 4.5)',
      'Ask ready answers(Haiku 5.5)',
    ]);
  });

  it.each([
    ['AURORA_EVALUATION', ['HAIKU', 'HAIKU_55', 'SONNET_55', 'OPUS'], 'Evaluates aurora visibility', 'HAIKU'],
    ['BATCH_NEAR_TERM', ALL_MODELS, 'Fast, cost-efficient model.', 'SONNET_55'],
    ['BATCH_FAR_TERM', ALL_MODELS, 'Fast, cost-efficient model.', 'HAIKU'],
    ['BRIEFING_GLOSS', ['HAIKU', 'HAIKU_55', 'OPUS'], 'Writes a short headline', 'HAIKU_55'],
    ['ASK', ['HAIKU', 'HAIKU_55'], 'Answers a typed question', 'HAIKU'],
    ['ASK_READY', ['HAIKU', 'HAIKU_55'], 'Writes the ready answers', 'HAIKU_55'],
  ])('%s lists its own cards, description and active model', async (tab, models, description, active) => {
    await openTab(tab);
    expect(cardModels()).toEqual(models);
    expect(screen.getAllByText(description, { exact: false }).length).toBeGreaterThan(0);
    expect(screen.getByTestId(`switch-${tab}-${active}`)).toBeDisabled();
    expect(screen.getByTestId(`switch-${tab}-${active}`)).toHaveTextContent('Active');
    const others = models.filter((m) => m !== active);
    expect(others.map((m) => screen.getByTestId(`switch-${tab}-${m}`).disabled)).toEqual(others.map(() => false));
  });

  it.each([
    ['AURORA_EVALUATION', ['aurora-thinking-note']],
    ['BATCH_NEAR_TERM', ['batch-info-panel']],
    ['BATCH_FAR_TERM', ['batch-info-panel']],
    ['BRIEFING_GLOSS', []],
    ['ASK', ['ask-model-note']],
    ['ASK_READY', ['ask-model-note']],
  ])('%s shows exactly its own notes and the about box', async (tab, present) => {
    await openTab(tab);
    const notes = ['aurora-thinking-note', 'batch-info-panel', 'ask-model-note'];
    expect(notes.filter((id) => screen.queryByTestId(id))).toEqual(present);
    expect(screen.getByText('About model configuration')).toBeInTheDocument();
  });

  it('names the offered models in the Ask note', async () => {
    await openTab('ASK');
    expect(screen.getByTestId('ask-model-note')).toHaveTextContent('Ask offers Haiku 4.5, Haiku 5.5.');
  });

  it('describes the two tiers and the cycles on a batch tab', async () => {
    await openTab('BATCH_NEAR_TERM');
    const panel = screen.getByTestId('batch-info-panel');
    for (const word of ['Near-term', 'Far-term', 'Settled', 'Transitional', 'Unsettled', 'zero requests']) {
      expect(panel).toHaveTextContent(word);
    }
  });

  it('writes the card figures from the served cost profile and token rates', async () => {
    await openTab('BATCH_NEAR_TERM');
    expect(screen.getByTestId('card-cost-SONNET_55')).toHaveTextContent('~£1.60 per request (measured)');
    expect(screen.getByTestId('card-cost-HAIKU')).toHaveTextContent('~£0.0040 per request (estimate)');
    expect(screen.getByTestId('card-cost-OPUS')).toHaveTextContent('Cost: unknown');
    expect(screen.getByTestId('card-rates-HAIKU')).toHaveTextContent('Token rates: £0.8/MTok in, £4/MTok out');
    expect(screen.getByTestId('card-rates-OPUS')).toHaveTextContent('Token rates: unknown');
  });

  it('writes the cost table rows, marking the active model', async () => {
    await openTab('BATCH_NEAR_TERM');
    const table = screen.getByTestId('cost-table');
    const rows = within(table).getAllByRole('row').map((r) => r.textContent);
    expect(rows).toEqual([
      'ModelPer requestPer dayBasis',
      'Haiku 4.5£0.0040£0.040estimate',
      'Haiku 5.5———',
      'Haiku 5.5 (thinking)———',
      'Sonnet 5.5(active)£1.60£24.00measured',
      'Opus———',
    ]);
    expect(screen.getByTestId('cost-table-summary')).toHaveTextContent(
      '12 cycles a day, 1 request per cycle, last 30 days',
    );
    expect(screen.getByTestId('cost-footnote')).toHaveTextContent('Batch API discount');
    expect(screen.getByTestId('cost-footnote')).not.toHaveTextContent('aurora');
  });

  it('adds the aurora caveat to the footnote on the aurora tab only', async () => {
    await mount();
    expect(screen.getByTestId('cost-footnote')).toHaveTextContent('these figures understate');
    expect(screen.getByTestId('cost-footnote')).not.toHaveTextContent('Batch API discount');
  });

  it.each(TABS)('%s saves exactly its own run type and the pressed model', async (tab) => {
    const target = DATA.configs[tab] === 'HAIKU' ? 'HAIKU_55' : 'HAIKU';
    setActiveModel.mockResolvedValue({ runType: tab, active: target });
    await openTab(tab);
    await act(async () => {
      fireEvent.click(screen.getByTestId(`switch-${tab}-${target}`));
    });
    expect(setActiveModel.mock.calls).toEqual([[tab, target]]);
    expect(screen.getByTestId(`switch-${tab}-${target}`)).toHaveTextContent('Active');
  });

  it('leaves every other run type on its own model after a save', async () => {
    setActiveModel.mockResolvedValue({ runType: 'AURORA_EVALUATION', active: 'OPUS' });
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByTestId('switch-AURORA_EVALUATION-OPUS'));
    });
    expect(screen.getByTestId('config-tab-BATCH_NEAR_TERM')).toHaveTextContent('(Sonnet 5.5)');
    expect(screen.getByTestId('config-tab-ASK_READY')).toHaveTextContent('(Haiku 5.5)');
  });

  it('disables every switch and says so while a save is in flight', async () => {
    let finish;
    setActiveModel.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await mount();
    fireEvent.click(screen.getByTestId('switch-AURORA_EVALUATION-OPUS'));
    const others = ['HAIKU_55', 'SONNET_55', 'OPUS'].map((m) => screen.getByTestId(`switch-AURORA_EVALUATION-${m}`));
    expect(others.map((b) => b.textContent)).toEqual(['Switching...', 'Switching...', 'Switching...']);
    expect(others.map((b) => b.disabled)).toEqual([true, true, true]);
    expect(screen.getByTestId('switch-AURORA_EVALUATION-HAIKU')).toHaveTextContent('Active');
    await act(async () => { finish({ runType: 'AURORA_EVALUATION', active: 'OPUS' }); });
    expect(screen.getByTestId('switch-AURORA_EVALUATION-HAIKU')).toHaveTextContent('Switch to Haiku 4.5');
    expect(screen.getByTestId('switch-AURORA_EVALUATION-HAIKU')).toBeEnabled();
  });

  it('names the run type when a save fails, keeps the cards, and clears the message on the next press', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setActiveModel.mockRejectedValueOnce(new Error('no')).mockReturnValue(new Promise(() => {}));
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByTestId('switch-AURORA_EVALUATION-OPUS'));
    });
    expect(screen.getByText('Failed to switch model for AURORA_EVALUATION')).toBeInTheDocument();
    expect(screen.getByTestId('switch-AURORA_EVALUATION-OPUS')).toBeEnabled();
    fireEvent.click(screen.getByTestId('switch-AURORA_EVALUATION-OPUS'));
    expect(screen.queryByText('Failed to switch model for AURORA_EVALUATION')).not.toBeInTheDocument();
  });

  it('keeps the focused switch and tab nodes through a save', async () => {
    setActiveModel.mockResolvedValue({ runType: 'AURORA_EVALUATION', active: 'OPUS' });
    await mount();
    const tab = screen.getByTestId('config-tab-AURORA_EVALUATION');
    const button = screen.getByTestId('switch-AURORA_EVALUATION-OPUS');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(screen.getByTestId('switch-AURORA_EVALUATION-OPUS')).toBe(button);
    expect(screen.getByTestId('config-tab-AURORA_EVALUATION')).toBe(tab);
  });

  it('still draws every card, on the default model, when the server sends only the model list', async () => {
    getAvailableModels.mockResolvedValue({ available: DATA.available });
    await mount();
    expect(cardModels()).toEqual(ALL_MODELS);
    expect(screen.getByTestId('switch-AURORA_EVALUATION-HAIKU')).toHaveTextContent('Active');
    expect(screen.getByTestId('card-rates-HAIKU')).toHaveTextContent('Token rates: unknown');
    expect(screen.getByTestId('cost-table-unavailable')).toBeInTheDocument();
  });

  it('asks for the models once, however often the tab changes', async () => {
    await mount();
    for (const tab of TABS) fireEvent.click(screen.getByTestId(`config-tab-${tab}`));
    expect(getAvailableModels).toHaveBeenCalledTimes(1);
    expect(setActiveModel).not.toHaveBeenCalled();
  });
});
