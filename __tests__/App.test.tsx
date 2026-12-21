import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '@/App';
import { t } from '@/translations';
import { Contact } from '@/types';

/**
 * App orchestre : chargement initial, navigation, CRUD contacts et réglages.
 * On isole la persistance et les vues lourdes pour ne tester que cette
 * orchestration — chaque vue possède déjà sa propre suite.
 */
// vi.hoisted : vi.mock est remonté en tête de fichier, la fabrique ne peut donc
// pas voir un const déclaré plus bas.
const dbMock = vi.hoisted(() => ({
  getConfig: vi.fn(),
  setConfig: vi.fn(),
  getContacts: vi.fn(),
  saveContacts: vi.fn(),
  deleteContact: vi.fn(),
  updateContactData: vi.fn(),
  testConnection: vi.fn(),
}));

vi.mock('@/services/db', () => ({ dbService: dbMock }));

// Vues remplacées par des sondes : elles exposent les props qui nous intéressent.
vi.mock('@/components/Dashboard', () => ({
  default: ({ contacts, onNavigate }: any) => (
    <div data-testid="dashboard">
      <span data-testid="count">{contacts.length}</span>
      <button onClick={() => onNavigate('finder')}>to-finder</button>
    </div>
  ),
}));

vi.mock('@/components/LeadFinder', () => ({
  default: ({ onAddContacts }: any) => (
    <div data-testid="finder">
      <button
        onClick={() =>
          onAddContacts([
            { id: 'new-1', name: 'Nouveau Lead', phone: '+213555000777', source: 'ai-search' },
          ])
        }
      >
        add-lead
      </button>
    </div>
  ),
}));

vi.mock('@/components/ContactManager', () => ({
  default: ({ contacts, onDelete, onUpdate }: any) => (
    <div data-testid="contacts">
      <span data-testid="count">{contacts.length}</span>
      <span data-testid="names">{contacts.map((c: Contact) => c.name).join(',')}</span>
      <span data-testid="statuses">{contacts.map((c: Contact) => c.status ?? '-').join(',')}</span>
      <button onClick={() => onDelete('db-1')}>delete-db-1</button>
      <button onClick={() => onUpdate('db-1', { status: 'interested' })}>promote-db-1</button>
      <button onClick={() => onUpdate('ghost', { status: 'interested' })}>promote-ghost</button>
    </div>
  ),
}));

vi.mock('@/components/CampaignRunner', () => ({
  default: () => <div data-testid="campaigns" />,
}));

vi.mock('@/components/WhatsAppCampaign', () => ({
  default: () => <div data-testid="whatsapp" />,
}));

const DEFAULT_URL = 'http://localhost/leadsup/api.php';

const storedContact: Contact = {
  id: 'db-1',
  name: 'Contact Base',
  phone: '+213555000111',
  source: 'manual',
  status: 'new',
};

/** Ouvre une vue depuis la barre latérale via son libellé anglais. */
const openView = (key: 'dashboard' | 'finder' | 'contacts' | 'campaigns' | 'settings') => {
  fireEvent.click(screen.getByText(t('en', key)));
};

/** Rend l'app et attend la fin du chargement initial des contacts. */
const renderApp = async () => {
  render(<App />);
  await screen.findByTestId('dashboard');
};

beforeEach(() => {
  localStorage.clear();
  // Réinitialisation explicite : clearAllMocks ne remet pas les implémentations,
  // une simulation d'échec ne doit pas fuiter vers le test suivant.
  dbMock.getConfig.mockReset().mockReturnValue({ useServer: false, serverUrl: DEFAULT_URL });
  dbMock.setConfig.mockReset();
  dbMock.getContacts.mockReset().mockResolvedValue([]);
  dbMock.saveContacts.mockReset().mockResolvedValue(undefined);
  dbMock.deleteContact.mockReset().mockResolvedValue(undefined);
  dbMock.updateContactData.mockReset().mockResolvedValue(undefined);
  dbMock.testConnection.mockReset().mockResolvedValue(true);
  vi.spyOn(window, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('App — initial load', () => {
  it('shows the dashboard first', async () => {
    // Arrange & Act
    render(<App />);

    // Assert
    expect(await screen.findByTestId('dashboard')).toBeInTheDocument();
  });

  it('passes the contacts read from the database down to the views', async () => {
    // Arrange
    dbMock.getContacts.mockResolvedValue([storedContact]);

    // Act
    render(<App />);

    // Assert
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
  });

  it('falls back to the local backup when the database read fails', async () => {
    // Arrange
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    dbMock.getContacts.mockRejectedValue(new Error('IndexedDB indisponible'));
    localStorage.setItem(
      'leadsup_contacts',
      JSON.stringify([
        { id: 'ls-1', name: 'Contact Local', phone: '+213555000999', source: 'manual' },
      ])
    );

    // Act
    render(<App />);

    // Assert
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
    expect(consoleError).toHaveBeenCalled();
  });

  it('survives a corrupt local backup instead of crashing', async () => {
    // Arrange
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    dbMock.getContacts.mockRejectedValue(new Error('IndexedDB indisponible'));
    localStorage.setItem('leadsup_contacts', '{ pas du json');

    // Act
    render(<App />);

    // Assert — l'app reste utilisable avec une liste vide
    expect(await screen.findByTestId('dashboard')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('0'));
    expect(consoleError).toHaveBeenCalled();
  });

  it('rejects a local backup that is not a contact list', async () => {
    // Arrange
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    dbMock.getContacts.mockRejectedValue(new Error('IndexedDB indisponible'));
    localStorage.setItem('leadsup_contacts', '{"nope":true}');

    // Act
    render(<App />);

    // Assert
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('0'));
    expect(consoleError).toHaveBeenCalled();
  });

  it('starts with an empty list when there is no backup at all', async () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => {});
    dbMock.getContacts.mockRejectedValue(new Error('IndexedDB indisponible'));

    // Act
    render(<App />);

    // Assert
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('0'));
  });
});

describe('App — navigation', () => {
  it('switches views from the sidebar', async () => {
    // Arrange
    await renderApp();

    // Act & Assert — chaque entrée monte sa vue
    openView('finder');
    expect(screen.getByTestId('finder')).toBeInTheDocument();

    openView('contacts');
    expect(screen.getByTestId('contacts')).toBeInTheDocument();

    openView('campaigns');
    expect(screen.getByTestId('campaigns')).toBeInTheDocument();

    openView('settings');
    expect(screen.getByText(t('en', 'backendSettings'))).toBeInTheDocument();
  });

  it('lets a view request navigation through onNavigate', async () => {
    // Arrange
    await renderApp();

    // Act
    fireEvent.click(screen.getByText('to-finder'));

    // Assert
    expect(screen.getByTestId('finder')).toBeInTheDocument();
  });

  it('mounts the WhatsApp view from its sidebar entry', async () => {
    // Arrange
    await renderApp();

    // Act
    fireEvent.click(screen.getByText('WhatsApp'));

    // Assert
    expect(screen.getByTestId('whatsapp')).toBeInTheDocument();
  });
});

describe('App — contact management', () => {
  it('saves imported leads and jumps to the contacts view', async () => {
    // Arrange
    await renderApp();
    openView('finder');

    // Act
    fireEvent.click(screen.getByText('add-lead'));

    // Assert
    await waitFor(() => expect(screen.getByTestId('contacts')).toBeInTheDocument());
    expect(dbMock.saveContacts).toHaveBeenCalledWith([
      { id: 'new-1', name: 'Nouveau Lead', phone: '+213555000777', source: 'ai-search' },
    ]);
    expect(screen.getByTestId('count')).toHaveTextContent('1');
  });

  it('keeps the new leads on screen even if the database write fails', async () => {
    // Arrange — mise à jour optimiste : l'utilisateur ne doit pas perdre sa recherche
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    dbMock.saveContacts.mockRejectedValue(new Error('disque plein'));
    await renderApp();
    openView('finder');

    // Act
    fireEvent.click(screen.getByText('add-lead'));

    // Assert
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
    expect(consoleError).toHaveBeenCalled();
  });

  it('removes a deleted contact from the list and the database', async () => {
    // Arrange
    dbMock.getContacts.mockResolvedValue([storedContact]);
    await renderApp();
    openView('contacts');

    // Act
    fireEvent.click(screen.getByText('delete-db-1'));

    // Assert
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('0'));
    expect(dbMock.deleteContact).toHaveBeenCalledWith('db-1');
  });

  it('merges an update into the existing contact without losing other fields', async () => {
    // Arrange
    dbMock.getContacts.mockResolvedValue([storedContact]);
    await renderApp();
    openView('contacts');

    // Act
    fireEvent.click(screen.getByText('promote-db-1'));

    // Assert
    await waitFor(() => expect(screen.getByTestId('statuses')).toHaveTextContent('interested'));
    expect(screen.getByTestId('names')).toHaveTextContent('Contact Base');
    expect(dbMock.updateContactData).toHaveBeenCalledWith('db-1', { status: 'interested' });
  });

  it('ignores an update aimed at an unknown contact', async () => {
    // Arrange
    dbMock.getContacts.mockResolvedValue([storedContact]);
    await renderApp();
    openView('contacts');

    // Act
    fireEvent.click(screen.getByText('promote-ghost'));

    // Assert — pas d'écriture fantôme en base
    await waitFor(() => expect(screen.getByTestId('statuses')).toHaveTextContent('new'));
    expect(dbMock.updateContactData).not.toHaveBeenCalled();
  });
});

describe('App — settings', () => {
  const openSettings = async () => {
    await renderApp();
    openView('settings');
  };

  it('switches the whole interface to French', async () => {
    // Arrange
    await openSettings();

    // Act
    fireEvent.click(screen.getByText('Français'));

    // Assert
    expect(screen.getByText(t('fr', 'backendSettings'))).toBeInTheDocument();
  });

  it('flips the layout to right-to-left for Arabic', async () => {
    // Arrange
    await openSettings();

    // Act
    fireEvent.click(screen.getByText('العربية'));

    // Assert
    expect(document.querySelector('[dir="rtl"]')).not.toBeNull();
  });

  it('confirms a successful connection test', async () => {
    // Arrange
    await openSettings();

    // Act
    fireEvent.click(screen.getByText(t('en', 'testConnection')));

    // Assert
    expect(await screen.findByText(t('en', 'connected'))).toBeInTheDocument();
  });

  it('reports a failed connection test', async () => {
    // Arrange
    dbMock.testConnection.mockResolvedValue(false);
    await openSettings();

    // Act
    fireEvent.click(screen.getByText(t('en', 'testConnection')));

    // Assert
    expect(await screen.findByText(t('en', 'connectionFailed'))).toBeInTheDocument();
  });

  it('restores the previous config after testing while server mode is off', async () => {
    // Arrange
    await openSettings();

    // Act
    fireEvent.click(screen.getByText(t('en', 'testConnection')));

    // Assert — le test force le mode serveur puis doit revenir en arrière
    await waitFor(() => expect(dbMock.setConfig).toHaveBeenLastCalledWith(false, DEFAULT_URL));
  });

  it('keeps server mode enabled after a test when the user asked for it', async () => {
    // Arrange
    dbMock.getConfig.mockReturnValue({ useServer: true, serverUrl: DEFAULT_URL });
    await openSettings();

    // Act
    fireEvent.click(screen.getByText(t('en', 'testConnection')));

    // Assert — aucun retour arrière : la config testée est celle voulue
    await waitFor(() => expect(dbMock.setConfig).toHaveBeenCalledTimes(1));
    expect(dbMock.setConfig).toHaveBeenCalledWith(true, DEFAULT_URL);
  });

  it('persists the chosen backend and confirms the save', async () => {
    // Arrange
    await openSettings();
    fireEvent.click(screen.getByRole('checkbox'));

    // Act
    fireEvent.click(screen.getByText(t('en', 'save')));

    // Assert
    expect(dbMock.setConfig).toHaveBeenCalledWith(true, DEFAULT_URL);
    expect(window.alert).toHaveBeenCalledWith(t('en', 'settingsSaved'));
  });

  it('saves an edited server URL', async () => {
    // Arrange
    await openSettings();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(screen.getByPlaceholderText(DEFAULT_URL), {
      target: { value: 'http://127.0.0.1:8899/api.php' },
    });

    // Act
    fireEvent.click(screen.getByText(t('en', 'save')));

    // Assert
    expect(dbMock.setConfig).toHaveBeenCalledWith(true, 'http://127.0.0.1:8899/api.php');
  });

  it('confirms the save in French once the language changed', async () => {
    // Arrange
    await openSettings();
    fireEvent.click(screen.getByText('Français'));

    // Act
    fireEvent.click(screen.getByText(t('fr', 'save')));

    // Assert — l'alerte ne doit plus être un texte anglais codé en dur
    expect(window.alert).toHaveBeenCalledWith(t('fr', 'settingsSaved'));
  });

  it('reloads the contacts from the newly selected backend after saving', async () => {
    // Arrange
    await openSettings();
    dbMock.getContacts.mockResolvedValue([storedContact]);

    // Act
    fireEvent.click(screen.getByText(t('en', 'save')));

    // Assert — le premier appel vient du montage, le second du changement de source
    await waitFor(() => expect(dbMock.getContacts).toHaveBeenCalledTimes(2));
  });
});
