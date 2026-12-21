import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { dbService } from '@/services/db';
import { Campaign, Contact } from '@/types';

const DEFAULT_URL = 'http://localhost/leadsup/api.php';
const SERVER_URL = 'http://example.test/api.php';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

const makeContact = (id: string, over: Partial<Contact> = {}): Contact => ({
  id,
  name: `Contact ${id}`,
  phone: `+21355500${id}`,
  source: 'manual',
  ...over,
});

const makeCampaign = (id: string): Campaign => ({
  id,
  name: `Campagne ${id}`,
  status: 'draft',
  templateId: 't1',
  contactIds: ['c1'],
  sentCount: 0,
  totalCount: 1,
  createdAt: 1700000000000,
});

/** Réponse HTTP réussie minimale, telle que la consomme services/db.ts. */
const ok = (body: unknown = {}) => ({ ok: true, json: async () => body });
/** Réponse HTTP en échec : le service doit basculer sur IndexedDB. */
const httpError = () => ({ ok: false, json: async () => ({}) });

let fetchMock: ReturnType<typeof vi.fn>;
let warn: ReturnType<typeof vi.spyOn>;

/** Active le mode serveur pour le test en cours. */
const useServerMode = (url = SERVER_URL) => dbService.setConfig(true, url);

/**
 * Vide les deux magasins entre les tests.
 * On ne supprime pas la base : services/db.ts ouvre une connexion par appel et
 * ne la referme jamais, donc un deleteDatabase resterait bloqué. Tant qu'elle
 * n'existe pas, on ne l'ouvre pas non plus : c'est au service de la créer, et
 * c'est ce chemin-là (onupgradeneeded) qu'on veut voir s'exécuter.
 */
const clearStores = async () => {
  const existing = await indexedDB.databases();
  if (!existing.some(entry => entry.name === 'LeadsUpDB')) return;

  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('LeadsUpDB', 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(['contacts', 'campaigns'], 'readwrite');
    transaction.objectStore('contacts').clear();
    transaction.objectStore('campaigns').clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });

  db.close();
};

/** Lit un magasin sans passer par le service, pour vérifier le miroir local. */
const readStore = async <T>(name: 'contacts' | 'campaigns'): Promise<T[]> => {
  // Base absente = miroir vide, et surtout : on ne la crée pas à la place du service.
  const existing = await indexedDB.databases();
  if (!existing.some(entry => entry.name === 'LeadsUpDB')) return [];

  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('LeadsUpDB', 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  const rows = await new Promise<T[]>((resolve, reject) => {
    const request = db.transaction(name, 'readonly').objectStore(name).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });

  db.close();
  return rows;
};

const lastCall = () => fetchMock.mock.calls[fetchMock.mock.calls.length - 1];

beforeEach(async () => {
  localStorage.clear();
  await clearStores();

  fetchMock = vi.fn(async () => ok());
  vi.stubGlobal('fetch', fetchMock);

  // Les replis serveur → local passent par console.warn : on le capture pour l'asserter.
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('dbService — configuration', () => {
  it('defaults to local mode on the localhost API', () => {
    // Arrange & Act
    const config = dbService.getConfig();

    // Assert
    expect(config).toEqual({ useServer: false, serverUrl: DEFAULT_URL });
  });

  it('persists the server mode and its URL', () => {
    // Act
    dbService.setConfig(true, SERVER_URL);

    // Assert
    expect(dbService.getConfig()).toEqual({ useServer: true, serverUrl: SERVER_URL });
    expect(localStorage.getItem('leadsup_use_server')).toBe('true');
    expect(localStorage.getItem('leadsup_server_url')).toBe(SERVER_URL);
  });

  it('strips the trailing slash so the query string stays valid', () => {
    // Act
    dbService.setConfig(true, `${SERVER_URL}/`);

    // Assert
    expect(dbService.getConfig().serverUrl).toBe(SERVER_URL);
  });

  it('switches back to local mode', () => {
    // Arrange
    dbService.setConfig(true, SERVER_URL);

    // Act
    dbService.setConfig(false, SERVER_URL);

    // Assert — l'URL est conservée pour un rebranchement ultérieur
    expect(dbService.getConfig()).toEqual({ useServer: false, serverUrl: SERVER_URL });
  });

  it('treats any other stored value as local mode', () => {
    // Arrange — valeur héritée d'une version antérieure
    localStorage.setItem('leadsup_use_server', '1');

    // Assert
    expect(dbService.getConfig().useServer).toBe(false);
  });
});

describe('dbService — testConnection', () => {
  it('accepts a server that reports status ok', async () => {
    // Arrange
    useServerMode();
    fetchMock.mockResolvedValue(ok({ status: 'ok' }));

    // Act
    const reachable = await dbService.testConnection();

    // Assert
    expect(reachable).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(`${SERVER_URL}?test=1`);
  });

  it('rejects a reachable server that answers something else', async () => {
    // Arrange
    useServerMode();
    fetchMock.mockResolvedValue(ok({ status: 'error' }));

    // Act & Assert
    await expect(dbService.testConnection()).resolves.toBe(false);
  });

  it('reports unreachable instead of throwing when the network fails', async () => {
    // Arrange
    useServerMode();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    // Act & Assert
    await expect(dbService.testConnection()).resolves.toBe(false);
  });

  it('probes the default URL when none was configured', async () => {
    // Arrange
    fetchMock.mockResolvedValue(ok({ status: 'ok' }));

    // Act
    await dbService.testConnection();

    // Assert
    expect(fetchMock).toHaveBeenCalledWith(`${DEFAULT_URL}?test=1`);
  });
});

describe('dbService — local mode (IndexedDB)', () => {
  it('starts from an empty contact list', async () => {
    // Act & Assert
    await expect(dbService.getContacts()).resolves.toEqual([]);
  });

  it('saves a contact and reads it back', async () => {
    // Arrange
    const contact = makeContact('c1', { category: 'Dentiste', status: 'new' });

    // Act
    await dbService.saveContact(contact);

    // Assert
    await expect(dbService.getContacts()).resolves.toEqual([contact]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('overwrites a contact saved under the same id', async () => {
    // Arrange
    await dbService.saveContact(makeContact('c1'));

    // Act
    await dbService.saveContact(makeContact('c1', { name: 'Nom corrigé' }));

    // Assert
    const contacts = await dbService.getContacts();
    expect(contacts).toHaveLength(1);
    expect(contacts[0].name).toBe('Nom corrigé');
  });

  it('saves a batch of contacts in one transaction', async () => {
    // Act
    await dbService.saveContacts([makeContact('c1'), makeContact('c2')]);

    // Assert
    const ids = (await dbService.getContacts()).map(c => c.id);
    expect(ids.sort()).toEqual(['c1', 'c2']);
  });

  it('accepts an empty batch without touching the store', async () => {
    // Arrange
    await dbService.saveContact(makeContact('c1'));

    // Act
    await dbService.saveContacts([]);

    // Assert
    await expect(dbService.getContacts()).resolves.toHaveLength(1);
  });

  it('deletes a contact by id', async () => {
    // Arrange
    await dbService.saveContacts([makeContact('c1'), makeContact('c2')]);

    // Act
    await dbService.deleteContact('c1');

    // Assert
    expect((await dbService.getContacts()).map(c => c.id)).toEqual(['c2']);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stays silent when deleting an unknown id', async () => {
    // Act & Assert — IndexedDB ne signale pas l'absence, l'appel doit rester sûr
    await expect(dbService.deleteContact('inconnu')).resolves.toBeUndefined();
  });

  it('merges a partial update into the stored contact', async () => {
    // Arrange
    await dbService.saveContact(makeContact('c1', { category: 'Dentiste', status: 'new' }));

    // Act
    await dbService.updateContactData('c1', { status: 'interested' });

    // Assert — seul le statut change, le reste est conservé
    const [stored] = await dbService.getContacts();
    expect(stored).toEqual({ ...makeContact('c1', { category: 'Dentiste' }), status: 'interested' });
  });

  it('ignores an update aimed at an unknown contact', async () => {
    // Arrange
    await dbService.saveContact(makeContact('c1'));

    // Act
    await dbService.updateContactData('fantome', { status: 'converted' });

    // Assert — aucune fiche fantôme n'est créée
    await expect(dbService.getContacts()).resolves.toEqual([makeContact('c1')]);
  });

  it('rejects a contact that carries no id instead of failing silently', async () => {
    // Act & Assert — la clé est le keyPath du magasin, un objet sans id est invalide
    await expect(dbService.saveContact({ name: 'Sans id' } as Contact)).rejects.toBeTruthy();
  });
});

describe('dbService — campaigns', () => {
  it('starts from an empty campaign list', async () => {
    // Act & Assert
    await expect(dbService.getCampaigns()).resolves.toEqual([]);
  });

  it('saves a campaign and reads it back', async () => {
    // Arrange
    const campaign = makeCampaign('k1');

    // Act
    await dbService.saveCampaign(campaign);

    // Assert
    await expect(dbService.getCampaigns()).resolves.toEqual([campaign]);
  });

  it('keeps campaigns local even in server mode', async () => {
    // Arrange
    useServerMode();

    // Act
    await dbService.saveCampaign(makeCampaign('k1'));

    // Assert — aucune route serveur n'existe pour les campagnes
    await expect(dbService.getCampaigns()).resolves.toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('updates a campaign in place as it progresses', async () => {
    // Arrange
    await dbService.saveCampaign(makeCampaign('k1'));

    // Act
    await dbService.saveCampaign({ ...makeCampaign('k1'), status: 'completed', sentCount: 1 });

    // Assert
    const [stored] = await dbService.getCampaigns();
    expect(stored).toMatchObject({ status: 'completed', sentCount: 1 });
  });
});

describe('dbService — server mode', () => {
  beforeEach(() => useServerMode());

  it('reads contacts from the server without touching IndexedDB', async () => {
    // Arrange
    const remote = [makeContact('r1')];
    fetchMock.mockResolvedValue(ok(remote));

    // Act
    const contacts = await dbService.getContacts();

    // Assert
    expect(contacts).toEqual(remote);
    expect(fetchMock).toHaveBeenCalledWith(SERVER_URL);
    await expect(readStore<Contact>('contacts')).resolves.toEqual([]);
  });

  it('posts a single contact as a one-item batch and mirrors it locally', async () => {
    // Arrange
    const contact = makeContact('c1');

    // Act
    await dbService.saveContact(contact);

    // Assert — le PHP attend toujours un tableau
    expect(lastCall()).toEqual([
      SERVER_URL,
      { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify([contact]) },
    ]);
    await expect(readStore<Contact>('contacts')).resolves.toEqual([contact]);
  });

  it('posts a batch of contacts and mirrors it locally', async () => {
    // Arrange
    const batch = [makeContact('c1'), makeContact('c2')];

    // Act
    await dbService.saveContacts(batch);

    // Assert
    expect(lastCall()).toEqual([
      SERVER_URL,
      { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(batch) },
    ]);
    await expect(readStore<Contact>('contacts')).resolves.toHaveLength(2);
  });

  it('sends only the changed fields on update', async () => {
    // Arrange
    await dbService.saveContact(makeContact('c1'));
    fetchMock.mockClear();

    // Act
    await dbService.updateContactData('c1', { status: 'converted' });

    // Assert
    expect(lastCall()).toEqual([
      SERVER_URL,
      { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ id: 'c1', status: 'converted' }) },
    ]);
    expect((await readStore<Contact>('contacts'))[0].status).toBe('converted');
  });

  it('still notifies the server for a contact missing from the local mirror', async () => {
    // Act — cas d'une fiche créée sur un autre poste
    await dbService.updateContactData('absent', { status: 'contacted' });

    // Assert — l'ordre part, mais rien n'est inventé en local
    expect(lastCall()[1]).toMatchObject({ method: 'PUT' });
    await expect(readStore<Contact>('contacts')).resolves.toEqual([]);
  });

  it('encodes the id in the delete query string', async () => {
    // Arrange — un id brut couperait la query string sur le &
    await dbService.saveContact(makeContact('a&b=c'));
    fetchMock.mockClear();

    // Act
    await dbService.deleteContact('a&b=c');

    // Assert
    expect(lastCall()).toEqual([`${SERVER_URL}?id=a%26b%3Dc`, { method: 'DELETE' }]);
    await expect(readStore<Contact>('contacts')).resolves.toEqual([]);
  });
});

describe('dbService — falling back to IndexedDB when the server fails', () => {
  beforeEach(() => useServerMode());

  it('serves the local copy when the read fails', async () => {
    // Arrange
    dbService.setConfig(false, SERVER_URL);
    await dbService.saveContact(makeContact('c1'));
    useServerMode();
    fetchMock.mockResolvedValue(httpError());

    // Act
    const contacts = await dbService.getContacts();

    // Assert
    expect(contacts).toEqual([makeContact('c1')]);
    expect(warn).toHaveBeenCalled();
  });

  it('serves the local copy when the network is down', async () => {
    // Arrange
    dbService.setConfig(false, SERVER_URL);
    await dbService.saveContact(makeContact('c1'));
    useServerMode();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    // Act & Assert
    await expect(dbService.getContacts()).resolves.toHaveLength(1);
    expect(warn).toHaveBeenCalled();
  });

  it('keeps a saved contact locally when the server refuses it', async () => {
    // Arrange
    fetchMock.mockResolvedValue(httpError());

    // Act
    await dbService.saveContact(makeContact('c1'));

    // Assert — la saisie de l'utilisateur n'est jamais perdue
    await expect(readStore<Contact>('contacts')).resolves.toEqual([makeContact('c1')]);
    expect(warn).toHaveBeenCalled();
  });

  it('keeps a saved batch locally when the server refuses it', async () => {
    // Arrange
    fetchMock.mockResolvedValue(httpError());

    // Act
    await dbService.saveContacts([makeContact('c1'), makeContact('c2')]);

    // Assert
    await expect(readStore<Contact>('contacts')).resolves.toHaveLength(2);
    expect(warn).toHaveBeenCalled();
  });

  it('applies an update locally when the server refuses it', async () => {
    // Arrange
    dbService.setConfig(false, SERVER_URL);
    await dbService.saveContact(makeContact('c1'));
    useServerMode();
    fetchMock.mockResolvedValue(httpError());

    // Act
    await dbService.updateContactData('c1', { status: 'interested' });

    // Assert
    expect((await readStore<Contact>('contacts'))[0].status).toBe('interested');
    expect(warn).toHaveBeenCalled();
  });

  it('does not invent a local contact when an update for an unknown id fails', async () => {
    // Arrange
    fetchMock.mockResolvedValue(httpError());

    // Act
    await dbService.updateContactData('absent', { status: 'interested' });

    // Assert
    await expect(readStore<Contact>('contacts')).resolves.toEqual([]);
    expect(warn).toHaveBeenCalled();
  });

  it('deletes the contact locally when the server refuses it', async () => {
    // Arrange
    dbService.setConfig(false, SERVER_URL);
    await dbService.saveContact(makeContact('c1'));
    useServerMode();
    fetchMock.mockResolvedValue(httpError());

    // Act
    await dbService.deleteContact('c1');

    // Assert — la fiche ne réapparaît pas au prochain démarrage hors ligne
    await expect(readStore<Contact>('contacts')).resolves.toEqual([]);
    expect(warn).toHaveBeenCalled();
  });
});
