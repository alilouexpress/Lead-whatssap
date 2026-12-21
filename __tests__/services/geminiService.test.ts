import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { findBusinessLeads, improveMessage } from '@/services/geminiService';

/**
 * Le service relaie tout vers le serveur Node (la clé Gemini ne doit jamais
 * atteindre le navigateur) : on remplace fetch pour tester le contrat HTTP
 * sans réseau.
 */
const RELAY = 'http://localhost:3001';

/** Construit une réponse fetch minimale. */
const jsonResponse = (body: unknown, ok = true) => ({
  ok,
  json: async () => body,
});

/** Réponse dont le corps n'est pas du JSON valide. */
const brokenResponse = (ok = false) => ({
  ok,
  json: async () => {
    throw new SyntaxError('Unexpected token');
  },
});

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('findBusinessLeads', () => {
  it('posts the search criteria to the relay endpoint', async () => {
    // Arrange
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, leads: [] }));

    // Act
    await findBusinessLeads('dentiste', 'Tébessa', 2, { lat: 35.4, lng: 8.12 });

    // Assert
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(`${RELAY}/gemini/find-leads`);
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({
      term: 'dentiste',
      location: 'Tébessa',
      page: 2,
      coordinates: { lat: 35.4, lng: 8.12 },
    });
  });

  it('sends an auth token so the relay can reject anonymous callers', async () => {
    // Arrange
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, leads: [] }));

    // Act
    await findBusinessLeads('plombier', 'Alger');

    // Assert — valeur exacte, pas seulement présence : le repli codé en dur
    // supprimé de apiConfig.ts suffisait à faire passer un simple toBeTruthy().
    const headers = fetchMock.mock.calls[0][1].headers;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['X-Auth-Token']).toBe('vitest-token-0123456789abcdef');
  });

  it('defaults to the first page when none is given', async () => {
    // Arrange
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, leads: [] }));

    // Act
    await findBusinessLeads('plombier', 'Alger');

    // Assert
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).page).toBe(1);
  });

  it('maps a relay lead onto a contact tagged as an AI search result', async () => {
    // Arrange
    fetchMock.mockResolvedValue(
      jsonResponse({
        ok: true,
        leads: [
          {
            name: 'Cabinet Dentaire',
            phone: '+213555000111',
            address: '12 rue Émile Zola',
            category: 'Santé',
          },
        ],
      })
    );

    // Act
    const [contact] = await findBusinessLeads('dentiste', 'Tébessa');

    // Assert
    expect(contact).toMatchObject({
      name: 'Cabinet Dentaire',
      phone: '+213555000111',
      address: '12 rue Émile Zola',
      category: 'Santé',
      source: 'ai-search',
      status: 'new',
    });
    expect(contact.id).toBeTruthy();
  });

  it('fills placeholder values for the fields the relay omitted', async () => {
    // Arrange — un lead sans aucun détail exploitable
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, leads: [{}] }));

    // Act
    const [contact] = await findBusinessLeads('dentiste', 'Tébessa');

    // Assert
    expect(contact.name).toBe('Unknown Business');
    expect(contact.phone).toBe('');
    expect(contact.address).toBe('');
    expect(contact.category).toBe('Uncategorized');
  });

  it('gives every lead a distinct id so React keys stay unique', async () => {
    // Arrange
    fetchMock.mockResolvedValue(
      jsonResponse({ ok: true, leads: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] })
    );

    // Act
    const contacts = await findBusinessLeads('dentiste', 'Tébessa');

    // Assert
    expect(new Set(contacts.map(c => c.id)).size).toBe(3);
  });

  it('returns an empty list when the relay reports no leads', async () => {
    // Arrange
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));

    // Act
    const contacts = await findBusinessLeads('dentiste', 'Tébessa');

    // Assert
    expect(contacts).toEqual([]);
  });

  it('returns an empty list when the relay sends a non-array payload', async () => {
    // Arrange — un objet au lieu d'un tableau ne doit pas faire planter l'UI
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, leads: { nope: true } }));

    // Act
    const contacts = await findBusinessLeads('dentiste', 'Tébessa');

    // Assert
    expect(contacts).toEqual([]);
  });

  it('surfaces the relay error message on a failed request', async () => {
    // Arrange
    fetchMock.mockResolvedValue(
      jsonResponse({ ok: false, error: 'Quota Gemini épuisé.' }, false)
    );

    // Act & Assert — l'utilisateur doit voir la vraie cause, pas un échec muet
    await expect(findBusinessLeads('dentiste', 'Tébessa')).rejects.toThrow('Quota Gemini épuisé.');
  });

  it('rejects when the relay answers 200 but reports ok=false', async () => {
    // Arrange
    fetchMock.mockResolvedValue(jsonResponse({ ok: false, error: 'Clé API manquante.' }));

    // Act & Assert
    await expect(findBusinessLeads('dentiste', 'Tébessa')).rejects.toThrow('Clé API manquante.');
  });

  it('falls back to a generic message when the error body is unreadable', async () => {
    // Arrange
    fetchMock.mockResolvedValue(brokenResponse());

    // Act & Assert
    await expect(findBusinessLeads('dentiste', 'Tébessa')).rejects.toThrow(
      'Échec de la recherche IA.'
    );
  });

  it('propagates a network failure instead of returning fake leads', async () => {
    // Arrange
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    // Act & Assert
    await expect(findBusinessLeads('dentiste', 'Tébessa')).rejects.toThrow('Failed to fetch');
  });
});

describe('improveMessage', () => {
  it('posts the text and the requested tone', async () => {
    // Arrange
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, text: 'Bonjour {name},' }));

    // Act
    await improveMessage('salut {name}', 'professional');

    // Assert
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(`${RELAY}/gemini/improve-message`);
    expect(JSON.parse(options.body)).toEqual({ text: 'salut {name}', tone: 'professional' });
  });

  it('returns the rewritten text on success', async () => {
    // Arrange
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, text: 'Bonjour {name},' }));

    // Act
    const result = await improveMessage('salut {name}', 'friendly');

    // Assert
    expect(result).toBe('Bonjour {name},');
  });

  it('keeps the original text when the relay fails', async () => {
    // Arrange
    fetchMock.mockResolvedValue(jsonResponse({ ok: false, error: 'boom' }, false));

    // Act
    const result = await improveMessage('salut {name}', 'persuasive');

    // Assert — perdre le brouillon de l'utilisateur serait pire que ne pas réécrire
    expect(result).toBe('salut {name}');
  });

  it('keeps the original text when the relay returns an empty rewrite', async () => {
    // Arrange
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, text: '' }));

    // Act
    const result = await improveMessage('salut {name}', 'friendly');

    // Assert
    expect(result).toBe('salut {name}');
  });

  it('keeps the original text when the network is unreachable', async () => {
    // Arrange
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Act
    const result = await improveMessage('salut {name}', 'friendly');

    // Assert — l'échec est journalisé, pas avalé en silence
    expect(result).toBe('salut {name}');
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
