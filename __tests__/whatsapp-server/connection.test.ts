// @vitest-environment node
/**
 * Tests de la logique de session WhatsApp : `connectToWhatsApp()` et son
 * handler `connection.update` (whatsapp-server/server.js, l. 205-329).
 *
 * Fichier séparé de server.test.ts pour une raison technique : là-bas le faux
 * Baileys expose `ev: { on: vi.fn() }`, qui accepte les abonnements puis jette
 * les callbacks. Toute la logique branchée dessus — génération du QR, backoff de
 * reconnexion, purge des credentials après échecs répétés — était donc
 * inatteignable. Ici le socket factice capture les handlers et les tests les
 * appellent directement.
 *
 * `connectToWhatsApp()` n'est pas exporté : `POST /reconnect` sert de
 * déclencheur, ce qui a l'avantage d'exercer le chemin réellement emprunté en
 * production plutôt qu'une fonction interne exposée pour les tests.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

// `server.js` est un module CommonJS externalisé : le `require` natif de Node
// ignore le registre de `vi.mock`. On sème donc le cache CJS avant l'import.
const requireFromServer = createRequire(new URL('../../whatsapp-server/server.js', import.meta.url));

type Handler = (update: any) => unknown;

/** Callbacks passés à `sock.ev.on`, par nom d'événement. */
const handlers = new Map<string, Handler>();

const socketEnd = vi.fn();
const socketLogout = vi.fn();
const saveCreds = vi.fn();

const makeWASocket = vi.fn(() => ({
  ev: {
    on: (event: string, handler: Handler) => {
      handlers.set(event, handler);
    },
  },
  end: socketEnd,
  logout: socketLogout,
  user: null,
}));

function seedModule(specifier: string, exports: unknown) {
  const resolved = requireFromServer.resolve(specifier);
  requireFromServer.cache[resolved] = {
    id: resolved,
    filename: resolved,
    path: resolved,
    loaded: true,
    children: [],
    paths: [],
    exports,
  } as unknown as NodeJS.Module;
}

seedModule('./gemini', { findBusinessLeads: vi.fn(), improveMessage: vi.fn() });
seedModule('@whiskeysockets/baileys', {
  makeWASocket,
  useMultiFileAuthState: vi.fn(async () => ({ state: {}, saveCreds })),
  fetchLatestBaileysVersion: vi.fn(async () => ({ version: [2, 3000, 0] })),
  // Valeur réelle de Baileys. Le serveur compare `statusCode` à cette constante
  // pour distinguer « session révoquée » (ne pas réessayer, effacer) de
  // « coupure réseau » (réessayer, conserver les credentials).
  DisconnectReason: { loggedOut: 401 },
});
seedModule('pino', () => ({ level: 'silent' }));

const TOKEN = 'connection-test-token-0123456789';

/** Fichier témoin déposé dans le dossier de session pour observer les purges. */
const CREDS_WITNESS = 'creds.json';

// Doivent rester alignés sur server.js : le backoff y vaut 3 s × tentative et la
// session est purgée au bout de MAX_RECONNECT_ATTEMPTS échecs consécutifs.
const BACKOFF_STEP_MS = 3000;
const MAX_RECONNECT_ATTEMPTS = 5;

const TRANSIENT_STATUS = 500;
const LOGGED_OUT_STATUS = 401;

let server: import('node:http').Server;
let baseUrl: string;
let authFolder: string;
let uploadFolder: string;
let setState: (next: Record<string, unknown>) => void;

let consoleLog: ReturnType<typeof vi.spyOn>;
let consoleWarn: ReturnType<typeof vi.spyOn>;
let consoleError: ReturnType<typeof vi.spyOn>;

async function call(route: string, init: RequestInit = {}) {
  const res = await fetch(baseUrl + route, {
    ...init,
    headers: { 'x-auth-token': TOKEN, ...(init.headers || {}) },
  });
  return { status: res.status, body: await res.json() };
}

/** État courant tel que l'UI le voit. */
async function status() {
  const { body } = await call('/status');
  return body as { state: string; qr: string | null; info: { connectedAt?: string } | null };
}

/**
 * Déclenche `connectToWhatsApp()` et repose les handlers capturés.
 * Lève plutôt que d'assertion : un échec ici n'est pas le sujet du test appelant.
 */
async function connect() {
  handlers.clear();
  const { status: code, body } = await call('/reconnect', { method: 'POST' });
  if (code !== 200) throw new Error(`/reconnect a répondu ${code}: ${JSON.stringify(body)}`);
}

/** Le handler `connection.update` posé par le dernier `connect()`. */
function connectionUpdate(): Handler {
  const handler = handlers.get('connection.update');
  if (!handler) throw new Error("connection.update non abonné : connect() n'a rien posé");
  return handler;
}

/**
 * Exécute `run()` en interceptant `setTimeout`, et renvoie les délais programmés.
 *
 * Deux raisons de ne pas laisser le vrai timer s'armer : le worker Vitest
 * resterait bloqué jusqu'à son échéance, et un `connectToWhatsApp()` tardif
 * remplacerait les handlers capturés par le test suivant. Le handle renvoyé est
 * inerte, donc le callback de reconnexion ne s'exécute jamais.
 *
 * L'interception est volontairement limitée à `run()` : `fetch` s'appuie sur des
 * timers internes, et les neutraliser pendant une requête HTTP la ferait pendre.
 */
async function captureScheduledDelays(run: () => Promise<unknown>): Promise<number[]> {
  const delays: number[] = [];
  const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((_fn: unknown, delay?: number) => {
    delays.push(Number(delay) || 0);
    return 0 as unknown as NodeJS.Timeout;
  }) as unknown as typeof setTimeout);

  try {
    await run();
  } finally {
    spy.mockRestore();
  }
  return delays;
}

/** Signale `n` coupures réseau consécutives et renvoie les délais programmés. */
function reportTransientFailures(n: number) {
  return captureScheduledDelays(async () => {
    for (let i = 0; i < n; i += 1) {
      await connectionUpdate()({
        connection: 'close',
        lastDisconnect: { error: { output: { statusCode: TRANSIENT_STATUS } } },
      });
    }
  });
}

const witnessPath = () => path.join(authFolder, CREDS_WITNESS);
const witnessExists = () => fs.existsSync(witnessPath());

beforeAll(async () => {
  // Impératif avant l'import : la logique testée appelle resetAuthFolder(), qui
  // efface le dossier de session. Sur le chemin par défaut, ces tests
  // supprimeraient la session WhatsApp réelle de l'utilisateur.
  authFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'leadsup-conn-auth-'));
  uploadFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'leadsup-conn-uploads-'));
  process.env.WHATSAPP_AUTH_FOLDER = authFolder;
  process.env.WHATSAPP_UPLOAD_FOLDER = uploadFolder;
  process.env.WHATSAPP_TOKEN = TOKEN;

  const imported: any = await import('@/whatsapp-server/server.js');
  const serverModule = imported.default ?? imported;
  setState = serverModule.__setStateForTests;

  await new Promise<void>((resolve) => {
    server = serverModule.app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // Le handler journalise chaque QR et chaque reconnexion : on tait la sortie
  // pour garder le rapport lisible, les espions restent assertables.
  consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
  consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
}, 60_000);

afterAll(async () => {
  consoleLog?.mockRestore();
  consoleWarn?.mockRestore();
  consoleError?.mockRestore();
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const folder of [authFolder, uploadFolder]) {
    if (folder) fs.rmSync(folder, { recursive: true, force: true });
  }
});

beforeEach(async () => {
  socketEnd.mockReset();
  socketLogout.mockReset();
  saveCreds.mockReset();

  await connect();

  // `reconnectAttempts` est un état de module que les tests font monter. Seul
  // `connection: 'open'` le remet à zéro, et c'est l'unique façon d'y toucher
  // sans exporter d'entrailles : sans ce reset, le compteur d'un test décalerait
  // le backoff attendu par le suivant.
  await connectionUpdate()({ connection: 'open' });

  setState({ connectionState: 'disconnected', connectionInfo: null, currentQR: null });

  fs.mkdirSync(authFolder, { recursive: true });
  fs.writeFileSync(witnessPath(), '{"noise":"synthetic-credentials"}');

  // Compteurs remis à zéro en fin de mise en place, pas au début : le `connect()`
  // ci-dessus ouvre un socket et ferme le précédent, donc un test qui compte les
  // appels partirait sinon de 1 au lieu de 0.
  socketEnd.mockClear();
  makeWASocket.mockClear();
  consoleLog.mockClear();
  consoleWarn.mockClear();
  consoleError.mockClear();
});

// ─── Abonnements ──────────────────────────────────────────────────────────────

describe('connectToWhatsApp', () => {
  it('subscribes to the two events the session depends on', async () => {
    // Arrange & Act — fait par beforeEach

    // Assert
    expect([...handlers.keys()].sort()).toEqual(['connection.update', 'creds.update']);
  });

  it('wires credential persistence to the Baileys save callback', async () => {
    // Assert — le handler doit être exactement `saveCreds` : un wrapper qui
    // oublierait de le rappeler ferait perdre la session à chaque redémarrage.
    expect(handlers.get('creds.update')).toBe(saveCreds);
  });

  it('closes the previous socket before opening a new one', async () => {
    // Act
    await connect();

    // Assert — laisser l'ancien socket ouvert ferait recevoir les messages en
    // double, WhatsApp acceptant plusieurs connexions pour un même appareil.
    expect(socketEnd).toHaveBeenCalledTimes(1);
    expect(makeWASocket).toHaveBeenCalledTimes(1);
  });

  it('still reconnects when closing the previous socket throws', async () => {
    // Arrange — un socket déjà mort lève sur end()
    socketEnd.mockImplementationOnce(() => {
      throw new Error('socket already destroyed');
    });

    // Act
    await connect();

    // Assert — la reconnexion aboutit et l'échec est tracé, pas avalé
    expect(handlers.has('connection.update')).toBe(true);
    expect(consoleWarn).toHaveBeenCalledWith(
      'Fermeture du socket précédent impossible:',
      'socket already destroyed'
    );
  });
});

// ─── QR code ──────────────────────────────────────────────────────────────────

describe('connection.update — QR code', () => {
  it('exposes a scannable PNG data URL when WhatsApp sends a QR', async () => {
    // Act
    await connectionUpdate()({ qr: '2@synthetic-qr-payload' });

    // Assert
    const { qr } = await status();
    expect(qr).toMatch(/^data:image\/png;base64,/);
  });

  it('reports the connecting state while a QR is pending', async () => {
    // Act
    await connectionUpdate()({ qr: '2@synthetic-qr-payload' });

    // Assert
    expect((await status()).state).toBe('connecting');
  });

  it('replaces the previous QR when WhatsApp rotates it', async () => {
    // Arrange
    await connectionUpdate()({ qr: '2@first-payload' });
    const first = (await status()).qr;

    // Act
    await connectionUpdate()({ qr: '2@second-payload-different-length' });

    // Assert — un QR périmé affiché indéfiniment bloquerait l'appairage
    expect((await status()).qr).not.toBe(first);
  });

  it('keeps serving when the QR payload cannot be encoded', async () => {
    // Arrange — au-delà de la capacité d'un QR en correction d'erreur « H »
    const oversized = 'x'.repeat(5000);

    // Act
    await connectionUpdate()({ qr: oversized });

    // Assert — l'échec est journalisé, l'état reste cohérent
    expect(consoleError).toHaveBeenCalledWith('Erreur génération QR:', expect.anything());
    const { state, qr } = await status();
    expect(state).toBe('connecting');
    expect(qr).toBeNull();
  });
});

// ─── Connexion établie ────────────────────────────────────────────────────────

describe('connection.update — connexion établie', () => {
  it('clears the QR and records the connection time when the link opens', async () => {
    // Arrange
    await connectionUpdate()({ qr: '2@synthetic-qr-payload' });

    // Act
    await connectionUpdate()({ connection: 'open' });

    // Assert
    const { state, qr, info } = await status();
    expect(state).toBe('connected');
    expect(qr).toBeNull();
    expect(Number.isNaN(Date.parse(info?.connectedAt ?? ''))).toBe(false);
  });

  it('resets the failure counter so a later outage restarts the backoff', async () => {
    // Arrange — deux échecs, puis une connexion réussie
    await reportTransientFailures(2);
    await connectionUpdate()({ connection: 'open' });

    // Act
    const delays = await reportTransientFailures(1);

    // Assert — sans reset, ce troisième échec attendrait 9 s au lieu de 3 s
    expect(delays).toEqual([BACKOFF_STEP_MS]);
  });
});

// ─── Déconnexion ──────────────────────────────────────────────────────────────

describe('connection.update — déconnexion', () => {
  it('marks the session as disconnected and drops the stale account info', async () => {
    // Arrange
    await connectionUpdate()({ connection: 'open' });

    // Act
    await reportTransientFailures(1);

    // Assert — laisser `info` en place afficherait un compte encore relié
    const { state, info } = await status();
    expect(state).toBe('disconnected');
    expect(info).toBeNull();
  });

  it('wipes the stored credentials when WhatsApp reports a logged-out session', async () => {
    // Arrange
    expect(witnessExists()).toBe(true);

    // Act
    const delays = await captureScheduledDelays(() =>
      Promise.resolve(
        connectionUpdate()({
          connection: 'close',
          lastDisconnect: { error: { output: { statusCode: LOGGED_OUT_STATUS } } },
        })
      )
    );

    // Assert — les credentials d'une session révoquée sont inutilisables : les
    // garder empêcherait un nouvel appairage, et aucune reconnexion ne doit être
    // programmée puisque la déconnexion est volontaire.
    expect(witnessExists()).toBe(false);
    expect(delays).toEqual([]);
  });

  it('keeps the credentials on a transient network failure', async () => {
    // Act
    await reportTransientFailures(1);

    // Assert — effacer ici forcerait un rescan du QR à chaque coupure réseau
    expect(witnessExists()).toBe(true);
  });

  it('grows the reconnection delay with each consecutive failure', async () => {
    // Act
    const delays = await reportTransientFailures(3);

    // Assert
    expect(delays).toEqual([BACKOFF_STEP_MS, BACKOFF_STEP_MS * 2, BACKOFF_STEP_MS * 3]);
  });

  it('purges the session after five consecutive failures', async () => {
    // Act — une session corrompue rejouerait indéfiniment le même échec
    await reportTransientFailures(MAX_RECONNECT_ATTEMPTS);

    // Assert
    expect(witnessExists()).toBe(false);
  });

  it('restarts immediately after purging, then backs off again', async () => {
    // Act
    const delays = await reportTransientFailures(MAX_RECONNECT_ATTEMPTS + 1);

    // Assert — comportement réel de server.js : le compteur est remis à zéro
    // avant le calcul du délai, donc la tentative qui suit la purge part sans
    // attente (nouveau QR affiché tout de suite), puis le backoff reprend à 3 s.
    expect(delays[MAX_RECONNECT_ATTEMPTS - 1]).toBe(0);
    expect(delays[MAX_RECONNECT_ATTEMPTS]).toBe(BACKOFF_STEP_MS);
  });
});
