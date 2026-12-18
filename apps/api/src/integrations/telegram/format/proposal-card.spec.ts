import {
  buildProposalCallbackData,
  buildProposalKeyboard,
  expandProposalId,
  parseProposalCallback,
  renderProposalCard,
  shortenProposalId,
} from './proposal-card';
import { TELEGRAM_MAX_CALLBACK_DATA_BYTES } from './constants';

const ID = '5e0f3a2b-7c1d-4e9a-b6f8-1d2c3b4a5e6f';

describe('proposal card', () => {
  it('keeps the callback_data limit constant at 64 bytes', () => {
    expect(TELEGRAM_MAX_CALLBACK_DATA_BYTES).toBe(64);
  });

  it('builds a keyboard with p:a / p:r callbacks within 64 bytes', () => {
    const kb = buildProposalKeyboard(ID);
    const [approve, reject] = kb.inline_keyboard[0];
    expect(approve.callback_data).toBe('p:a:5e0f3a2b7c1d4e9ab6f81d2c3b4a5e6f');
    expect(reject.callback_data).toBe('p:r:5e0f3a2b7c1d4e9ab6f81d2c3b4a5e6f');
    for (const b of [approve, reject]) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
  });

  it('allows custom labels', () => {
    const kb = buildProposalKeyboard(ID, { approve: 'Yes', reject: 'No' });
    expect(kb.inline_keyboard[0].map((b) => b.text)).toEqual(['Yes', 'No']);
  });

  it('round-trips parse and expand', () => {
    const parsed = parseProposalCallback(buildProposalCallbackData('reject', ID));
    expect(parsed).toEqual({ action: 'reject', shortId: '5e0f3a2b7c1d4e9ab6f81d2c3b4a5e6f' });
    expect(expandProposalId(parsed?.shortId ?? '')).toBe(ID);
    expect(shortenProposalId(ID.toUpperCase())).toBe('5e0f3a2b7c1d4e9ab6f81d2c3b4a5e6f');
  });

  it('rejects malformed callbacks without throwing', () => {
    for (const bad of [
      undefined,
      null,
      '',
      'x:a:5e0f3a2b7c1d4e9ab6f81d2c3b4a5e6f',
      'p:x:5e0f3a2b7c1d4e9ab6f81d2c3b4a5e6f',
      'p:a:short',
      'p:a:5e0f3a2b7c1d4e9ab6f81d2c3b4a5e6f:extra',
      'p:a:' + 'g'.repeat(32),
      'p:a:' + 'a'.repeat(100),
    ]) {
      expect(parseProposalCallback(bad)).toBeNull();
    }
  });

  it('throws on invalid ids when building', () => {
    expect(() => buildProposalCallbackData('approve', 'nope')).toThrow();
    expect(() => expandProposalId('nope')).toThrow();
  });

  it('renders an escaped card', () => {
    const html = renderProposalCard({
      proposalId: ID,
      kind: 'price_change',
      title: 'Subir <precio>',
      summary: 'Burger +10% & combos',
      details: [{ label: 'Sucursal', value: 'Centro <1>' }],
    });
    expect(html).toContain('<b>Subir &lt;precio&gt;</b>');
    expect(html).toContain('<i>price_change</i>');
    expect(html).toContain('Burger +10% &amp; combos');
    expect(html).toContain('• <b>Sucursal:</b> Centro &lt;1&gt;');
  });

  it('renders a minimal card', () => {
    expect(renderProposalCard({ proposalId: ID })).toContain('<b>Propuesta pendiente</b>');
  });
});
