import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import LeadFinder from '@/components/LeadFinder';
import { findBusinessLeads } from '@/services/geminiService';
import { t, translations } from '@/translations';
import { Contact, Language } from '@/types';

vi.mock('@/services/geminiService', () => ({
  findBusinessLeads: vi.fn(),
}));

const findLeads = vi.mocked(findBusinessLeads);

const defaultProps = {
  onAddContacts: vi.fn(),
  // `as Language` et non `as const` : voir ContactManager.test.tsx — un littéral
  // figé à 'en' interdit `setup({ lang: 'fr' })`, que les tests de langue utilisent.
  lang: 'en' as Language,
  t: (key: keyof typeof translations['en'], params?: any) => t('en', key, params),
};

const DEFAULT_CENTER = { lat: 48.8566, lng: 2.3522 };

/** Coordonnées du géocodeur Nominatim : renvoyées en chaînes, comme la vraie API. */
const ALGER = [{ lat: '36.7538', lon: '3.0588' }];

const makeLeads = (ids: string[]): Contact[] =>
  ids.map(id => ({
    id,
    name: `Lead ${id}`,
    phone: `+21355500${id}`,
    source: 'ai-search',
    address: `${id} rue de Test`,
    category: 'Dentiste',
  }));

/**
 * Leaflet est chargé par CDN dans index.html : on remplace le global `L` par une
 * doublure inspectable et on capture les gestionnaires d'événements de la carte.
 */
let map: Record<string, any>;
let marker: Record<string, any>;
let handlers: Record<string, (arg?: any) => void>;
let getCurrentPosition: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;

const installLeaflet = () => {
  handlers = {};
  marker = { setLatLng: vi.fn(), addTo: vi.fn() };
  marker.addTo.mockReturnValue(marker);

  map = {
    getCenter: vi.fn(() => DEFAULT_CENTER),
    getZoom: vi.fn(() => 13),
    flyTo: vi.fn(),
    setView: vi.fn(),
    on: vi.fn((event: string, handler: (arg?: any) => void) => {
      handlers[event] = handler;
    }),
  };
  map.setView.mockReturnValue(map);

  (globalThis as any).L = {
    map: vi.fn(() => map),
    tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
    divIcon: vi.fn(() => ({})),
    marker: vi.fn(() => marker),
  };
};

const setup = (props: Partial<typeof defaultProps> = {}) =>
  render(<LeadFinder {...defaultProps} {...props} />);

/** Fait répondre le service page par page ; la dernière réponse est réutilisée ensuite. */
const respondWith = (...pages: Contact[][]) => {
  let index = 0;
  findLeads.mockImplementation(async () => pages[Math.min(index++, pages.length - 1)]);
};

/** Saisit un métier puis soumet le formulaire de recherche. */
const submitSearch = (term: string) => {
  fireEvent.change(screen.getByPlaceholderText(/Business type/), { target: { value: term } });
  fireEvent.submit(document.querySelector('form')!);
};

const typeLocation = (value: string) =>
  fireEvent.change(screen.getByPlaceholderText(/City or Area/), { target: { value } });

const locationInput = () => screen.getByPlaceholderText(/City or Area/);
const goToLocationButton = () => screen.getByTitle('Go to location on Map');

/** Ouvre la carte de résultat correspondante (le titre porte le nom du prospect). */
const leadCard = (name: string) => screen.getByTitle(name).closest('.cursor-pointer') as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  installLeaflet();
  findLeads.mockResolvedValue([]);

  fetchMock = vi.fn(async () => ({ json: async () => ALGER }));
  vi.stubGlobal('fetch', fetchMock);

  getCurrentPosition = vi.fn();
  Object.defineProperty(navigator, 'geolocation', {
    value: { getCurrentPosition },
    configurable: true,
    writable: true,
  });

  vi.spyOn(window, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LeadFinder — rendering', () => {
  it('renders the search form and the map by default', () => {
    // Arrange & Act
    setup();

    // Assert
    expect(screen.getByText('Find New Leads')).toBeInTheDocument();
    expect(
      screen.getByText('Use AI to discover business contacts using the Map for precision.')
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Business type (e.g., Dentist, Florist)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('City or Area (e.g., New York, London)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(screen.getByText('Hide Map')).toBeInTheDocument();
  });

  it('renders in French', () => {
    // Arrange & Act
    setup({ lang: 'fr', t: (key, params) => t('fr', key, params) });

    // Assert
    expect(screen.getByText('Trouver des prospects')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rechercher' })).toBeInTheDocument();
  });

  it('renders in Arabic', () => {
    // Arrange & Act
    setup({ lang: 'ar', t: (key, params) => t('ar', key, params) });

    // Assert
    expect(screen.getByText('البحث عن عملاء جدد')).toBeInTheDocument();
  });
});

describe('LeadFinder — map setup', () => {
  it('centres the map on Paris and tracks it as the search target', () => {
    // Arrange & Act
    setup();

    // Assert
    expect(map.setView).toHaveBeenCalledWith([DEFAULT_CENTER.lat, DEFAULT_CENTER.lng], 13);
    expect(marker.addTo).toHaveBeenCalledWith(map);
  });

  it('recentres on the browser position when geolocation answers', () => {
    // Arrange
    getCurrentPosition.mockImplementation((onSuccess: any) =>
      onSuccess({ coords: { latitude: 36.7538, longitude: 3.0588 } })
    );

    // Act
    setup();

    // Assert
    expect(map.setView).toHaveBeenCalledWith([36.7538, 3.0588], 13);
  });

  it('follows the map centre when the user drags it', async () => {
    // Arrange
    setup();
    map.getCenter.mockReturnValue({ lat: 36.75, lng: 3.06 });

    // Act
    act(() => handlers.move());

    // Assert — le repère suit et la prochaine recherche part de ce point
    expect(marker.setLatLng).toHaveBeenCalledWith({ lat: 36.75, lng: 3.06 });

    respondWith(makeLeads(['a']), []);
    submitSearch('dentiste');
    await screen.findByText('Found 1 results');
    expect(findLeads).toHaveBeenCalledWith('dentiste', 'Nearby', 1, { lat: 36.75, lng: 3.06 });
  });

  it('flies to the point the user clicks on the map', () => {
    // Arrange
    setup();

    // Act
    act(() => handlers.click({ latlng: { lat: 1, lng: 2 } }));

    // Assert
    expect(map.flyTo).toHaveBeenCalledWith({ lat: 1, lng: 2 }, 13);
  });

  it('hides and restores the map panel', () => {
    // Arrange
    setup();
    expect(screen.getByText('Drag the map to target your search area.')).toBeInTheDocument();

    // Act
    fireEvent.click(screen.getByText('Hide Map'));

    // Assert
    expect(screen.getByText('Show Map')).toBeInTheDocument();
    expect(screen.queryByText('Drag the map to target your search area.')).not.toBeInTheDocument();

    // Act
    fireEvent.click(screen.getByText('Show Map'));

    // Assert
    expect(screen.getByText('Hide Map')).toBeInTheDocument();
  });
});

describe('LeadFinder — geocoding the location field', () => {
  it('flies the map to the geocoded location', async () => {
    // Arrange
    setup();
    typeLocation('Alger');

    // Act
    fireEvent.click(goToLocationButton());

    // Assert
    await waitFor(() => expect(map.flyTo).toHaveBeenCalledWith([36.7538, 3.0588], 13));
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('q=Alger'));
  });

  it('geocodes when Enter is pressed in the location field', async () => {
    // Arrange
    setup();
    typeLocation('Alger');

    // Act
    fireEvent.keyDown(locationInput(), { key: 'Enter' });

    // Assert
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  });

  it('ignores other keys in the location field', () => {
    // Arrange
    setup();
    typeLocation('Alger');

    // Act
    fireEvent.keyDown(locationInput(), { key: 'a' });

    // Assert
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not geocode while the map is hidden', () => {
    // Arrange
    setup();
    typeLocation('Alger');
    fireEvent.click(screen.getByText('Hide Map'));

    // Act
    fireEvent.keyDown(locationInput(), { key: 'Enter' });

    // Assert — sans carte affichée il n'y a rien à recentrer
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not geocode an empty location', () => {
    // Arrange
    setup();

    // Act
    fireEvent.click(goToLocationButton());

    // Assert
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('warns when the location has no match', async () => {
    // Arrange
    fetchMock.mockResolvedValue({ json: async () => [] });
    setup();
    typeLocation('Nulle part');

    // Act
    fireEvent.click(goToLocationButton());

    // Assert
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith('Location not found on map.'));
    expect(map.flyTo).not.toHaveBeenCalled();
  });

  it('logs a geocoding failure without breaking the page', async () => {
    // Arrange
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    setup();
    typeLocation('Alger');

    // Act
    fireEvent.click(goToLocationButton());

    // Assert
    await waitFor(() => expect(consoleError).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
  });
});

describe('LeadFinder — searching', () => {
  it('refuses to search without a business type', () => {
    // Arrange
    setup();

    // Act
    fireEvent.submit(document.querySelector('form')!);

    // Assert
    expect(findLeads).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
  });

  it('accumulates pages until a batch comes back empty', async () => {
    // Arrange
    setup();
    respondWith(makeLeads(['a', 'b', 'c', 'd', 'e']), []);

    // Act
    submitSearch('dentiste');

    // Assert
    expect(await screen.findByText('Found 5 results')).toBeInTheDocument();
    expect(findLeads).toHaveBeenCalledTimes(2);
    expect(findLeads).toHaveBeenNthCalledWith(2, 'dentiste', 'Nearby', 2, DEFAULT_CENTER);
  });

  it('searches near the map centre when no city is typed', async () => {
    // Arrange
    setup();
    respondWith(makeLeads(['a']), []);

    // Act
    submitSearch('dentiste');

    // Assert
    await screen.findByText('Found 1 results');
    expect(findLeads).toHaveBeenNthCalledWith(1, 'dentiste', 'Nearby', 1, DEFAULT_CENTER);
  });

  it('prefers the typed city over the map label', async () => {
    // Arrange
    setup();
    respondWith(makeLeads(['a']), []);
    typeLocation('Alger');

    // Act
    submitSearch('dentiste');

    // Assert
    await screen.findByText('Found 1 results');
    expect(findLeads).toHaveBeenNthCalledWith(1, 'dentiste', 'Alger', 1, DEFAULT_CENTER);
  });

  it('searches globally without coordinates when the map is hidden', async () => {
    // Arrange
    setup();
    respondWith(makeLeads(['a']), []);
    fireEvent.click(screen.getByText('Hide Map'));

    // Act
    submitSearch('dentiste');

    // Assert
    await screen.findByText('Found 1 results');
    expect(findLeads).toHaveBeenNthCalledWith(1, 'dentiste', 'Global', 1, undefined);
  });

  it('drops leads already returned by an earlier page', async () => {
    // Arrange — la page 2 renvoie exactement les mêmes fiches
    setup();
    const page = makeLeads(['a', 'b', 'c', 'd', 'e']);
    respondWith(page, page, []);

    // Act
    submitSearch('dentiste');

    // Assert — aucun doublon, et la pagination continue sur un lot plein
    expect(await screen.findByText('Found 5 results')).toBeInTheDocument();
    expect(findLeads).toHaveBeenCalledTimes(3);
  });

  it('stops paginating when a short page brings nothing new', async () => {
    // Arrange
    setup();
    respondWith(makeLeads(['a', 'b', 'c']), makeLeads(['a']));

    // Act
    submitSearch('dentiste');

    // Assert
    expect(await screen.findByText('Found 3 results')).toBeInTheDocument();
    expect(findLeads).toHaveBeenCalledTimes(2);
  });

  it('stops after ten pages even when the service keeps answering', async () => {
    // Arrange — garde-fou contre une boucle infinie
    setup();
    findLeads.mockImplementation(async (_term, _loc, page) =>
      makeLeads([1, 2, 3, 4, 5].map(n => `p${page}-${n}`))
    );

    // Act
    submitSearch('dentiste');

    // Assert
    expect(await screen.findByText('Found 50 results')).toBeInTheDocument();
    expect(findLeads).toHaveBeenCalledTimes(10);
  });

  it('stops the running search on demand', async () => {
    // Arrange — lot bloqué pour pouvoir cliquer pendant le chargement
    let release: (leads: Contact[]) => void = () => {};
    findLeads.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    setup();
    submitSearch('dentiste');

    // Act
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    await act(async () => release(makeLeads(['a', 'b', 'c', 'd', 'e'])));

    // Assert — le premier lot est conservé, aucune page suivante n'est demandée
    await waitFor(() => expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument());
    expect(findLeads).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Found 5 results')).toBeInTheDocument();
  });

  it('surfaces the failure message from the service', async () => {
    // Arrange
    setup();
    findLeads.mockRejectedValue(new Error('Quota dépassé'));

    // Act
    submitSearch('dentiste');

    // Assert
    expect(await screen.findByText('Quota dépassé')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
  });

  it('falls back to a generic message when the failure carries none', async () => {
    // Arrange
    setup();
    findLeads.mockRejectedValue(new Error(''));

    // Act
    submitSearch('dentiste');

    // Assert
    expect(await screen.findByText(t('en', 'errorFetch'))).toBeInTheDocument();
  });

  it('clears the previous error and results when a new search starts', async () => {
    // Arrange
    setup();
    findLeads.mockRejectedValue(new Error('Quota dépassé'));
    submitSearch('dentiste');
    await screen.findByText('Quota dépassé');

    // Act
    respondWith(makeLeads(['a']), []);
    submitSearch('fleuriste');

    // Assert
    expect(await screen.findByText('Found 1 results')).toBeInTheDocument();
    expect(screen.queryByText('Quota dépassé')).not.toBeInTheDocument();
  });
});

describe('LeadFinder — selecting and saving results', () => {
  const search = async (leads = makeLeads(['a', 'b'])) => {
    respondWith(leads, []);
    submitSearch('dentiste');
    await screen.findByText(`Found ${leads.length} results`);
  };

  it('toggles a lead in and out of the selection', async () => {
    // Arrange
    setup();
    await search();
    expect(screen.getByText('Save Selected (0)')).toBeDisabled();

    // Act
    fireEvent.click(leadCard('Lead a'));

    // Assert
    expect(screen.getByText('Save Selected (1)')).not.toBeDisabled();

    // Act — second clic : désélection
    fireEvent.click(leadCard('Lead a'));

    // Assert
    expect(screen.getByText('Save Selected (0)')).toBeDisabled();
  });

  it('saves only the selected leads and resets the search', async () => {
    // Arrange
    const onAddContacts = vi.fn();
    setup({ onAddContacts });
    await search();
    fireEvent.click(leadCard('Lead b'));

    // Act
    fireEvent.click(screen.getByText('Save Selected (1)'));

    // Assert
    expect(onAddContacts).toHaveBeenCalledWith([makeLeads(['b'])[0]]);
    expect(window.alert).toHaveBeenCalledWith('Saved 1 leads to your database!');
    expect(screen.queryByText(/Found/)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Business type/)).toHaveValue('');
  });

  it('saves every result at once', async () => {
    // Arrange
    const onAddContacts = vi.fn();
    setup({ onAddContacts });
    await search();

    // Act
    fireEvent.click(screen.getByText('Save All'));

    // Assert
    expect(onAddContacts).toHaveBeenCalledWith(makeLeads(['a', 'b']));
    expect(window.alert).toHaveBeenCalledWith('Saved 2 leads to your database!');
    expect(screen.queryByText(/Found/)).not.toBeInTheDocument();
  });

  it('shows a placeholder for a lead without a phone number', async () => {
    // Arrange
    const noPhone: Contact[] = [
      { id: 'x', name: 'Lead x', phone: '', source: 'ai-search', address: 'x rue', category: 'Dentiste' },
    ];

    // Act
    setup();
    await search(noPhone);

    // Assert
    expect(screen.getByText('No phone found')).toBeInTheDocument();
  });
});

describe('LeadFinder — details modal', () => {
  const openDetails = async () => {
    respondWith(makeLeads(['a', 'b']), []);
    submitSearch('dentiste');
    await screen.findByText('Found 2 results');
    fireEvent.click(screen.getAllByTitle('View Details')[0]);
  };

  it('opens the details of a lead without selecting it', async () => {
    // Arrange
    setup();

    // Act
    await openDetails();

    // Assert — le clic sur la loupe ne doit pas cocher la fiche
    // L'adresse apparaît deux fois : sur la fiche et dans la modale.
    expect(screen.getAllByText('a rue de Test')).toHaveLength(2);
    expect(screen.getByText('ai-search')).toBeInTheDocument();
    expect(screen.getByText('Save Selected (0)')).toBeDisabled();
  });

  it('closes the details from the footer button', async () => {
    // Arrange
    setup();
    await openDetails();

    // Act
    fireEvent.click(screen.getByText('Close'));

    // Assert
    expect(screen.queryByText('Close')).not.toBeInTheDocument();
  });

  it('closes the details from the header cross', async () => {
    // Arrange
    setup();
    await openDetails();
    const modal = document.querySelector('.fixed.inset-0') as HTMLElement;

    // Act
    fireEvent.click(modal.querySelectorAll('button')[0]);

    // Assert
    expect(screen.queryByText('Close')).not.toBeInTheDocument();
  });

  it('shows readable placeholders when address and phone are missing', async () => {
    // Arrange — verrouille la clé de traduction noAddress, qui manquait
    respondWith(
      [{ id: 'x', name: 'Lead x', phone: '', source: 'ai-search', category: 'Dentiste' }],
      []
    );
    setup();
    submitSearch('dentiste');
    await screen.findByText('Found 1 results');

    // Act
    fireEvent.click(screen.getByTitle('View Details'));

    // Assert
    expect(screen.getByText('No address found')).toBeInTheDocument();
    expect(screen.getAllByText('No phone found')).toHaveLength(2);
  });
});
