import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import WhatsAppCampaign from '@/components/WhatsAppCampaign';
import { Contact } from '@/types';

/**
 * Le composant parle au relais Node du port 3001. On remplace fetch pour que la
 * suite reste hors ligne et déterministe, en routant par URL comme le vrai
 * serveur : /status, /send, /logout, /reconnect.
 */
const SERVER = 'http://localhost:3001';

type StatusPayload = {
  state: 'disconnected' | 'connecting' | 'connected';
  qr?: string | null;
  info?: { phone: string; name: string; picture: string | null; connectedAt: string } | null;
};

const CONNECTED_INFO = {
  phone: '213555000111',
  name: 'Compte Test',
  picture: null,
  connectedAt: '2026-08-24T10:00:00.000Z',
};

const CONNECTED: StatusPayload = { state: 'connected', qr: null, info: CONNECTED_INFO };

const fetchMock = vi.fn();
const createObjectURL = vi.fn(() => 'blob:stub');
const revokeObjectURL = vi.fn();

/** Configure la réponse de /status ; /send répond ok sauf indication contraire. */
const relay = (status: StatusPayload, sendReply: unknown = { ok: true }) => {
  fetchMock.mockImplementation(async (url: string) => {
    if (String(url).endsWith('/status')) return { ok: true, json: async () => status };
    if (String(url).endsWith('/send')) return { ok: true, json: async () => sendReply };
    return { ok: true, json: async () => ({ ok: true }) };
  });
};

const contacts: Contact[] = [
  { id: 'c1', name: 'Alice', phone: '+213555000111', source: 'manual', status: 'new', category: 'Dentiste' },
  { id: 'c2', name: 'Bob', phone: '+213555000222', source: 'manual', status: 'new' },
];

const renderCampaign = (props: Partial<{ contacts: Contact[]; lang: 'en' | 'fr' | 'ar' }> = {}) =>
  render(
    <WhatsAppCampaign
      contacts={props.contacts ?? contacts}
      lang={props.lang ?? 'en'}
      t={((key: string) => key) as any}
    />
  );

/** Attend la première réponse de /status. */
const waitForFirstPoll = async () => {
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
};

/** Passe de l'étape connexion à l'étape message (exige un état connecté). */
const gotoCompose = async () => {
  fireEvent.click(await screen.findByText(/Next/));
};

/** Rédige un message puis ouvre la sélection des destinataires. */
const gotoContacts = async (message = 'Bonjour {name}') => {
  await gotoCompose();
  fireEvent.change(screen.getByPlaceholderText(/Hello \{name\}/), { target: { value: message } });
  fireEvent.click(screen.getByText('Next →'));
  await screen.findByPlaceholderText(/Search by name/);
};

/** Force un délai inter-messages déterministe (min = max). */
const setDelay = (seconds: number) => {
  const [min, max] = screen.getAllByRole('spinbutton');
  fireEvent.change(min, { target: { value: String(seconds) } });
  fireEvent.change(max, { target: { value: String(seconds) } });
};

/** Retourne les FormData de tous les appels à /send. */
const sendPayloads = (): FormData[] =>
  fetchMock.mock.calls
    .filter(([url]) => String(url).endsWith('/send'))
    .map(([, init]) => init.body as FormData);

const defineOn = (target: object, key: string, value: unknown) =>
  Object.defineProperty(target, key, { value, configurable: true, writable: true });

beforeEach(() => {
  fetchMock.mockReset();
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  relay({ state: 'disconnected', qr: null });
  vi.stubGlobal('fetch', fetchMock);
  // jsdom n'implémente pas les URL d'objets : on les définit sans casser `new URL`.
  defineOn(URL, 'createObjectURL', createObjectURL);
  defineOn(URL, 'revokeObjectURL', revokeObjectURL);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(window, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('WhatsAppCampaign — connection step', () => {
  it('warns that the relay is offline when it cannot be reached', async () => {
    // Arrange
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    // Act
    renderCampaign();

    // Assert
    expect(await screen.findByText(/WhatsApp server offline/)).toBeInTheDocument();
    expect(screen.getByText(/Non connecté/)).toBeInTheDocument();
  });

  it('displays the QR code returned by the relay', async () => {
    // Arrange
    relay({ state: 'connecting', qr: 'data:image/png;base64,QRSTUB' });

    // Act
    renderCampaign();

    // Assert
    expect(await screen.findByAltText('QR Code')).toHaveAttribute('src', 'data:image/png;base64,QRSTUB');
    expect(screen.getByText(/QR code expires in 60 seconds/)).toBeInTheDocument();
  });

  it('shows a spinner while connecting without a QR code yet', async () => {
    // Arrange
    relay({ state: 'connecting', qr: null });

    // Act
    renderCampaign();

    // Assert
    expect(await screen.findByText('Connecting…')).toBeInTheDocument();
  });

  it('shows the linked account once WhatsApp is connected', async () => {
    // Arrange
    relay(CONNECTED);

    // Act
    renderCampaign();

    // Assert
    expect(await screen.findByText('Compte Test')).toBeInTheDocument();
    expect(screen.getByText('213555000111')).toBeInTheDocument();
    expect(screen.getByText(/WhatsApp connecté/)).toBeInTheDocument();
  });

  it('asks the relay to reconnect on demand', async () => {
    // Arrange
    renderCampaign();

    // Act
    fireEvent.click(await screen.findByText('Reconnect'));

    // Assert
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(`${SERVER}/reconnect`, expect.objectContaining({ method: 'POST' }))
    );
  });

  it('logs out only after the user confirms', async () => {
    // Arrange
    relay(CONNECTED);
    renderCampaign();

    // Act
    fireEvent.click(await screen.findByText('Disconnect'));

    // Assert
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(`${SERVER}/logout`, expect.objectContaining({ method: 'POST' }))
    );
  });

  it('keeps the session when the disconnect prompt is dismissed', async () => {
    // Arrange
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    relay(CONNECTED);
    renderCampaign();

    // Act
    fireEvent.click(await screen.findByText('Disconnect'));

    // Assert
    await waitForFirstPoll();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/logout'))).toBe(false);
  });

  it('sends the auth token with every relay call', async () => {
    // Arrange & Act
    renderCampaign();

    // Assert — un relais protégé refuserait un appel sans en-tête. On vérifie la
    // valeur exacte et non sa simple présence : la version précédente retombait
    // sur un token codé en dur, ce qui satisfaisait `toBeTruthy()` sans qu'aucune
    // configuration ne soit réellement transmise.
    await waitForFirstPoll();
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers['X-Auth-Token']).toBe('vitest-token-0123456789abcdef');
  });
});

describe('WhatsAppCampaign — compose step', () => {
  beforeEach(() => relay(CONNECTED));

  it('blocks the next step until a message is written', async () => {
    // Arrange
    renderCampaign();
    await gotoCompose();

    // Act & Assert
    expect(screen.getByText('Next →')).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText(/Hello \{name\}/), { target: { value: 'Salut' } });
    expect(screen.getByText('Next →')).not.toBeDisabled();
  });

  it('previews the message with the first contact name substituted', async () => {
    // Arrange
    renderCampaign();
    await gotoCompose();

    // Act
    fireEvent.change(screen.getByPlaceholderText(/Hello \{name\}/), {
      target: { value: 'Bonjour {name}, offre spéciale' },
    });

    // Assert
    expect(screen.getByText('Bonjour Alice, offre spéciale')).toBeInTheDocument();
  });

  it('attaches a file and lets the user remove it', async () => {
    // Arrange
    const { container } = renderCampaign();
    await gotoCompose();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;

    // Act
    fireEvent.change(input, { target: { files: [new File(['x'], 'photo.png', { type: 'image/png' })] } });

    // Assert
    expect(await screen.findByText('photo.png')).toBeInTheDocument();

    // Act — retrait de la pièce jointe
    const row = screen.getByText('photo.png').closest('.items-center') as HTMLElement;
    fireEvent.click(row.querySelector('button')!);

    // Assert
    expect(screen.queryByText('photo.png')).not.toBeInTheDocument();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:stub');
  });

  it('refuses a file over the 50 MB relay limit', async () => {
    // Arrange
    const { container } = renderCampaign();
    await gotoCompose();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const huge = new File(['x'], 'video.mp4', { type: 'video/mp4' });
    defineOn(huge, 'size', 60 * 1024 * 1024);

    // Act
    fireEvent.change(input, { target: { files: [huge] } });

    // Assert
    expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('50MB'));
    expect(screen.queryByText('video.mp4')).not.toBeInTheDocument();
  });

  it('goes back to the connection step', async () => {
    // Arrange
    renderCampaign();
    await gotoCompose();

    // Act
    fireEvent.click(screen.getByText('← Back'));

    // Assert
    expect(await screen.findByText('Compte Test')).toBeInTheDocument();
  });
});

describe('WhatsAppCampaign — recipients step', () => {
  beforeEach(() => relay(CONNECTED));

  it('lists every contact and starts with none selected', async () => {
    // Arrange & Act
    renderCampaign();
    await gotoContacts();

    // Assert
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.getByText('0 contacts selected')).toBeInTheDocument();
    expect(screen.getByText(/Launch Campaign/)).toBeDisabled();
  });

  it('selects and clears the whole filtered list', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();

    // Act
    fireEvent.click(screen.getByText('Select all'));

    // Assert
    expect(screen.getByText('2 contacts selected')).toBeInTheDocument();
    expect(screen.getByText(/Launch Campaign \(2\)/)).not.toBeDisabled();

    // Act
    fireEvent.click(screen.getByText('Clear'));

    // Assert
    expect(screen.getByText('0 contacts selected')).toBeInTheDocument();
  });

  it('toggles a single recipient', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();
    const [aliceBox] = screen.getAllByRole('checkbox');

    // Act
    fireEvent.click(aliceBox);

    // Assert
    expect(screen.getByText('1 contacts selected')).toBeInTheDocument();

    // Act — second clic : désélection
    fireEvent.click(aliceBox);

    // Assert
    expect(screen.getByText('0 contacts selected')).toBeInTheDocument();
  });

  it('filters by name, phone and category', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();
    const search = screen.getByPlaceholderText(/Search by name/);

    // Act & Assert — par nom
    fireEvent.change(search, { target: { value: 'bob' } });
    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();

    // Act & Assert — par téléphone
    fireEvent.change(search, { target: { value: '555000111' } });
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.queryByText('Bob')).not.toBeInTheDocument();

    // Act & Assert — par catégorie
    fireEvent.change(search, { target: { value: 'dentiste' } });
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.queryByText('Bob')).not.toBeInTheDocument();
  });

  it('shows an empty state when nothing matches the search', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();

    // Act
    fireEvent.change(screen.getByPlaceholderText(/Search by name/), { target: { value: 'zzz' } });

    // Assert
    expect(screen.getByText('No contacts match your search.')).toBeInTheDocument();
  });

  it('limits Select all to the contacts currently visible', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();
    fireEvent.change(screen.getByPlaceholderText(/Search by name/), { target: { value: 'bob' } });

    // Act
    fireEvent.click(screen.getByText('Select all'));

    // Assert — Alice est filtrée, elle ne doit pas être ajoutée
    expect(screen.getByText('1 contacts selected')).toBeInTheDocument();
  });

  it('reflects the configured delay range', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();

    // Act
    setDelay(7);

    // Assert
    expect(screen.getByText('7–7s')).toBeInTheDocument();
  });
});

describe('WhatsAppCampaign — sending', () => {
  beforeEach(() => relay(CONNECTED));

  /** Ne garde qu'un destinataire : aucun délai n'est appliqué au dernier envoi. */
  const selectOnly = (name: string) => {
    fireEvent.change(screen.getByPlaceholderText(/Search by name/), { target: { value: name } });
    fireEvent.click(screen.getByText('Select all'));
  };

  const launch = () => fireEvent.click(screen.getByText(/Launch Campaign/));

  it('posts the personalized message with a digits-only phone number', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts('Bonjour {name}');
    selectOnly('Alice');

    // Act
    launch();

    // Assert
    await waitFor(() => expect(sendPayloads()).toHaveLength(1));
    const form = sendPayloads()[0];
    expect(form.get('phone')).toBe('213555000111');
    expect(form.get('message')).toBe('Bonjour Alice');
    expect(form.get('file')).toBeNull();
  });

  it('reports a delivered message and completes the campaign', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();
    selectOnly('Alice');

    // Act
    launch();

    // Assert
    expect(await screen.findByText('sent')).toBeInTheDocument();
    expect(await screen.findByText('Campaign Complete!')).toBeInTheDocument();
  });

  it('marks a message failed and surfaces the relay error', async () => {
    // Arrange
    relay(CONNECTED, { ok: false, error: 'not on whatsapp' });
    renderCampaign();
    await gotoContacts();
    selectOnly('Alice');

    // Act
    launch();

    // Assert
    expect(await screen.findByText('not on whatsapp')).toBeInTheDocument();
  });

  it('marks a message failed when the relay is unreachable mid-campaign', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();
    selectOnly('Alice');
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).endsWith('/send')) throw new TypeError('Failed to fetch');
      return { ok: true, json: async () => CONNECTED };
    });

    // Act
    launch();

    // Assert
    expect(await screen.findByText('Network error')).toBeInTheDocument();
  });

  it('skips a contact whose phone number holds no digits', async () => {
    // Arrange
    renderCampaign({
      contacts: [{ id: 'c9', name: 'Sans Numéro', phone: '---', source: 'manual', status: 'new' }],
    });
    await gotoContacts();
    fireEvent.click(screen.getByText('Select all'));

    // Act
    launch();

    // Assert — aucun appel réseau, statut ignoré
    expect(await screen.findByText('skipped')).toBeInTheDocument();
    expect(sendPayloads()).toHaveLength(0);
  });

  it('attaches the media file and reuses the message as caption', async () => {
    // Arrange
    const { container } = renderCampaign();
    await gotoCompose();
    fireEvent.change(screen.getByPlaceholderText(/Hello \{name\}/), { target: { value: 'Promo {name}' } });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'flyer.png', { type: 'image/png' })] } });
    fireEvent.click(screen.getByText('Next →'));
    await screen.findByPlaceholderText(/Search by name/);
    selectOnly('Alice');

    // Act
    launch();

    // Assert
    await waitFor(() => expect(sendPayloads()).toHaveLength(1));
    const form = sendPayloads()[0];
    expect((form.get('file') as File).name).toBe('flyer.png');
    expect(form.get('caption')).toBe('Promo Alice');
  });

  it('counts every outcome in the summary once the queue drains', async () => {
    // Arrange — l'ignoré passe en premier : un contact sauté n'attend aucun délai
    renderCampaign({
      contacts: [
        { id: 'c9', name: 'Sans Numéro', phone: '---', source: 'manual', status: 'new' },
        { id: 'c1', name: 'Alice', phone: '+213555000111', source: 'manual', status: 'new' },
      ],
    });
    await gotoContacts();
    fireEvent.click(screen.getByText('Select all'));

    // Act
    launch();

    // Assert
    expect(await screen.findByText('Campaign Complete!')).toBeInTheDocument();
    expect(screen.getByText('1 sent · 0 failed · 1 skipped')).toBeInTheDocument();
  });

  it('stops the campaign before the remaining contacts are contacted', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();
    fireEvent.click(screen.getByText('Select all'));
    setDelay(2);
    launch();
    await waitFor(() => expect(sendPayloads()).toHaveLength(1));

    // Act — pendant le délai qui précède le second envoi
    fireEvent.click(screen.getByText('Stop'));

    // Assert — le second contact n'est jamais appelé
    await new Promise(resolve => setTimeout(resolve, 2600));
    expect(sendPayloads()).toHaveLength(1);
  }, 10000);

  it('pauses and resumes the queue', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();
    fireEvent.click(screen.getByText('Select all'));
    setDelay(2);
    launch();
    await waitFor(() => expect(sendPayloads()).toHaveLength(1));

    // Act
    fireEvent.click(screen.getByText('Pause'));

    // Assert
    expect(await screen.findByText('Resume')).toBeInTheDocument();

    // Act
    fireEvent.click(screen.getByText('Resume'));

    // Assert — la file reprend et se termine
    expect(
      await screen.findByText('Campaign Complete!', undefined, { timeout: 8000 })
    ).toBeInTheDocument();
  }, 15000);

  it('exports the results as a CSV report', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();
    selectOnly('Alice');
    launch();
    await screen.findByText('Campaign Complete!');
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    // Act
    fireEvent.click(screen.getByText('Download Report'));

    // Assert
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(clickSpy).toHaveBeenCalled();
  });

  it('returns to the compose step for a new campaign', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();
    selectOnly('Alice');
    launch();
    await screen.findByText('Campaign Complete!');

    // Act
    fireEvent.click(screen.getByText('New Campaign'));

    // Assert
    expect(screen.getByPlaceholderText(/Hello \{name\}/)).toBeInTheDocument();
    expect(screen.queryByText('Campaign Complete!')).not.toBeInTheDocument();
  });

  it('does nothing when the launch is attempted with no recipient', async () => {
    // Arrange
    renderCampaign();
    await gotoContacts();

    // Act — le bouton est désactivé, le clic ne doit rien déclencher
    launch();

    // Assert
    await waitForFirstPoll();
    expect(sendPayloads()).toHaveLength(0);
    expect(screen.getByPlaceholderText(/Search by name/)).toBeInTheDocument();
  });
});

describe('WhatsAppCampaign — localisation', () => {
  it('renders the wizard in French', async () => {
    // Arrange
    relay(CONNECTED);

    // Act
    renderCampaign({ lang: 'fr' });

    // Assert
    expect(await screen.findByText('Campagne WhatsApp')).toBeInTheDocument();
    expect(screen.getByText('Connecté en tant que')).toBeInTheDocument();
  });

  it('renders the wizard in Arabic with a right-to-left layout', async () => {
    // Arrange
    relay(CONNECTED);

    // Act
    const { container } = renderCampaign({ lang: 'ar' });

    // Assert
    expect(await screen.findByText('حملة واتساب')).toBeInTheDocument();
    expect(container.querySelector('[dir="rtl"]')).not.toBeNull();
  });
});
