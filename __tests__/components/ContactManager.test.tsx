import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import ContactManager from '@/components/ContactManager';
import { t, translations } from '@/translations';
import { Contact, ContactStatus, Language } from '@/types';

const contacts: Contact[] = [
  { id: '1', name: 'Alice Martin', phone: '+33612345678', category: 'VIP', address: '1 rue de Paris', source: 'manual', status: 'new' },
  { id: '2', name: 'Bob Dupont', phone: '+33698765432', category: 'Lead', address: '2 rue de Lyon', source: 'ai-search', status: 'contacted' },
  { id: '3', name: 'Carla Nomad', phone: '', category: '   ', source: 'manual' },
];

const defaultProps = {
  contacts,
  onDelete: vi.fn(),
  onUpdate: vi.fn(),
  onImport: vi.fn(),
  // `as Language` et non `as const` : `setup` accepte `Partial<typeof defaultProps>`,
  // donc un littéral figé à 'en' rendait `setup({ lang: 'fr' })` impossible à
  // compiler alors que les tests de localisation en dépendent.
  lang: 'en' as Language,
  t: (key: keyof typeof translations['en'], params?: any) => t('en', key, params),
};

const setup = (props: Partial<typeof defaultProps> = {}) =>
  render(<ContactManager {...defaultProps} {...props} />);

const defineOn = (target: object, key: string, value: unknown) =>
  Object.defineProperty(target, key, { value, configurable: true, writable: true });

/** Le libellé des boutons est dans un <span> : on remonte au bouton cliquable. */
const button = (label: string) => screen.getByText(label).closest('button')!;

/** La fiche d'un contact : son titre porte le nom affiché. */
const card = (name: string) => screen.getByTitle(name).closest('.group') as HTMLElement;

const statusBadge = (name: string) => card(name).querySelector('.pt-3')!.firstElementChild as HTMLElement;

const modal = () => document.querySelector('.fixed.inset-0') as HTMLElement;

const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;

/**
 * Dépose un CSV dans l'input caché et attend la fin de lecture.
 * On s'accroche à `loadend`, déclenché après le `onload` du composant : pas de
 * délai arbitraire, donc pas d'instabilité quand la machine est chargée.
 */
const importCsv = async (content: string) => {
  const file = new File([content], 'contacts.csv', { type: 'text/csv' });
  const started = readers.length;
  fireEvent.change(fileInput(), { target: { files: [file] } });

  const reader = readers[started];
  if (!reader) return; // le composant n'a lancé aucune lecture

  await act(async () => {
    await new Promise<void>(resolve => reader.addEventListener('loadend', () => resolve()));
  });
};

/** Ouvre la modale et remplit les champs fournis. */
const fillNewContact = (fields: Partial<Record<'name' | 'phone' | 'category' | 'address', string>>) => {
  const placeholders = {
    name: 'ex: John Doe',
    phone: 'ex: +123456789',
    category: 'ex: VIP',
    address: 'ex: New York',
  } as const;
  Object.entries(fields).forEach(([field, value]) => {
    fireEvent.change(screen.getByPlaceholderText(placeholders[field as keyof typeof placeholders]), {
      target: { value },
    });
  });
};

let createObjectURL: ReturnType<typeof vi.fn>;
let anchorClick: ReturnType<typeof vi.fn>;
let downloadName: string | null;
/** Les FileReader créés par le composant, dans l'ordre : voir importCsv. */
let readers: FileReader[];

beforeEach(() => {
  vi.clearAllMocks();
  downloadName = null;

  // On garde la vraie lecture, on note juste l'instance pour pouvoir l'attendre.
  readers = [];
  const readAsText = FileReader.prototype.readAsText;
  vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function (this: FileReader, blob: Blob) {
    readers.push(this);
    return readAsText.call(this, blob);
  });

  createObjectURL = vi.fn(() => 'blob:stub');
  // jsdom n'implémente pas les URL d'objets : on les pose sans casser `new URL`.
  defineOn(URL, 'createObjectURL', createObjectURL);
  defineOn(URL, 'revokeObjectURL', vi.fn());

  // Le composant télécharge via un <a> temporaire : on capture son attribut download.
  anchorClick = vi.fn(function (this: HTMLAnchorElement) {
    downloadName = this.getAttribute('download');
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(anchorClick as any);

  // Identifiants déterministes pour les contacts créés (import CSV et ajout manuel).
  let sequence = 0;
  defineOn(crypto, 'randomUUID', vi.fn(() => `id-${++sequence}`));

  vi.spyOn(window, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ContactManager — contact cards', () => {
  it('renders the header and every contact', () => {
    // Arrange & Act
    setup();

    // Assert
    expect(screen.getByText('My Contacts')).toBeInTheDocument();
    expect(screen.getByText('Manage your saved leads and import lists.')).toBeInTheDocument();
    expect(screen.getByText('Alice Martin')).toBeInTheDocument();
    expect(screen.getByText('Bob Dupont')).toBeInTheDocument();
    expect(screen.getByText('Carla Nomad')).toBeInTheDocument();
  });

  it('shows the phone, address, category and initial of a contact', () => {
    // Arrange & Act
    setup();

    // Assert
    expect(within(card('Alice Martin')).getByText('+33612345678')).toBeInTheDocument();
    expect(within(card('Alice Martin')).getByText('1 rue de Paris')).toBeInTheDocument();
    expect(within(card('Alice Martin')).getByText('VIP')).toBeInTheDocument();
    expect(within(card('Alice Martin')).getByText('A')).toBeInTheDocument();
  });

  it('falls back to readable placeholders when phone, address and category are missing', () => {
    // Arrange & Act
    setup({ contacts: [{ id: 'x', name: 'Carla Nomad', phone: '', source: 'manual' }] });

    // Assert
    expect(within(card('Carla Nomad')).getByText('N/A')).toBeInTheDocument();
    expect(within(card('Carla Nomad')).getByText('No address found')).toBeInTheDocument();
    expect(within(card('Carla Nomad')).getByText('Lead')).toBeInTheDocument();
  });

  it('labels a contact without a status as new', () => {
    // Arrange & Act
    setup();

    // Assert
    expect(statusBadge('Carla Nomad')).toHaveTextContent('New');
  });

  it('gives every status its own colour so cards stay scannable', () => {
    // Arrange
    const statuses: ContactStatus[] = ['new', 'contacted', 'interested', 'converted', 'do_not_contact'];
    const coloured = statuses.map((status, index) => ({
      id: `s${index}`,
      name: `Contact ${status}`,
      phone: '+213555000111',
      source: 'manual' as const,
      status,
    }));

    // Act
    setup({ contacts: coloured });

    // Assert
    const palette = statuses.map(status => {
      const badge = statusBadge(`Contact ${status}`);
      return badge.className.match(/bg-\w+-100/)![0];
    });
    expect(new Set(palette).size).toBe(statuses.length);
  });

  it('deletes the contact whose bin icon is clicked', () => {
    // Arrange
    const onDelete = vi.fn();
    setup({ onDelete });

    // Act
    fireEvent.click(card('Bob Dupont').querySelector('button')!);

    // Assert
    expect(onDelete).toHaveBeenCalledWith('2');
  });

  it('updates a status from the card dropdown', () => {
    // Arrange
    const onUpdate = vi.fn();
    setup({ onUpdate });

    // Act
    fireEvent.change(card('Alice Martin').querySelector('select')!, {
      target: { value: 'interested' },
    });

    // Assert
    expect(onUpdate).toHaveBeenCalledWith('1', { status: 'interested' });
  });

  it('offers the five statuses in the card dropdown', () => {
    // Arrange & Act
    setup();

    // Assert
    const options = Array.from(card('Alice Martin').querySelectorAll('option')).map(o => o.value);
    expect(options).toEqual(['new', 'contacted', 'interested', 'converted', 'do_not_contact']);
  });
});

describe('ContactManager — empty state', () => {
  it('invites the user to add or import when there is no contact', () => {
    // Arrange & Act
    setup({ contacts: [] });

    // Assert
    expect(screen.getByText('No contacts yet')).toBeInTheDocument();
    expect(screen.getByText('Import a CSV file, use the Lead Finder, or add one manually.')).toBeInTheDocument();
    expect(screen.getByText('Upload CSV List')).toBeInTheDocument();
  });

  it('hides the filter button when there is nothing to filter', () => {
    // Arrange & Act
    setup({ contacts: [] });

    // Assert
    expect(screen.queryByText('Filters')).not.toBeInTheDocument();
  });

  it('disables the export button when there is nothing to export', () => {
    // Arrange & Act
    setup({ contacts: [] });

    // Assert
    expect(button('Export CSV')).toBeDisabled();
  });

  it('opens the add modal from the empty state', () => {
    // Arrange
    setup({ contacts: [] });

    // Act
    fireEvent.click(screen.getAllByText('Add Contact')[1]);

    // Assert
    expect(screen.getByPlaceholderText('ex: John Doe')).toBeInTheDocument();
  });

  it('opens the file picker from the empty state', () => {
    // Arrange
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    setup({ contacts: [] });

    // Act
    fireEvent.click(screen.getByText('Upload CSV List'));

    // Assert
    expect(pick).toHaveBeenCalled();
  });
});

describe('ContactManager — category filters', () => {
  const openFilters = () => fireEvent.click(button('Filters'));

  /** Le panneau de filtres, pour ne pas confondre ses pastilles avec les avatars des fiches. */
  const filterPanel = () => screen.getByText('Filter by Category').closest('.mb-6') as HTMLElement;

  it('lists one chip per category, grouping the uncategorised ones', () => {
    // Arrange
    setup();

    // Act
    openFilters();

    // Assert
    const chips = Array.from(filterPanel().querySelectorAll('.rounded-full')).map(c => c.textContent);
    expect(chips).toEqual(['Lead', 'Uncategorized', 'VIP']);
  });

  it('narrows the list to the selected category', () => {
    // Arrange
    setup();
    openFilters();

    // Act
    fireEvent.click(screen.getByText('VIP', { selector: 'button' }));

    // Assert
    expect(screen.getByText('Alice Martin')).toBeInTheDocument();
    expect(screen.queryByText('Bob Dupont')).not.toBeInTheDocument();
    expect(screen.queryByText('Carla Nomad')).not.toBeInTheDocument();
  });

  it('combines several categories and counts them on the button', () => {
    // Arrange
    setup();
    openFilters();

    // Act
    fireEvent.click(screen.getByText('VIP', { selector: 'button' }));
    fireEvent.click(screen.getByText('Lead', { selector: 'button' }));

    // Assert
    expect(screen.getByText('Alice Martin')).toBeInTheDocument();
    expect(screen.getByText('Bob Dupont')).toBeInTheDocument();
    expect(screen.queryByText('Carla Nomad')).not.toBeInTheDocument();
    expect(button('Filters')).toHaveTextContent('2');
  });

  it('keeps the contacts that have no category under Uncategorized', () => {
    // Arrange
    setup();
    openFilters();

    // Act
    fireEvent.click(screen.getByText('Uncategorized', { selector: 'button' }));

    // Assert
    expect(screen.getByText('Carla Nomad')).toBeInTheDocument();
    expect(screen.queryByText('Alice Martin')).not.toBeInTheDocument();
  });

  it('removes a category when its chip is clicked again', () => {
    // Arrange
    setup();
    openFilters();
    fireEvent.click(screen.getByText('VIP', { selector: 'button' }));

    // Act
    fireEvent.click(screen.getByText('VIP', { selector: 'button' }));

    // Assert
    expect(screen.getByText('Bob Dupont')).toBeInTheDocument();
    expect(button('Filters')).not.toHaveTextContent('1');
  });

  it('clears every filter at once', () => {
    // Arrange
    setup();
    openFilters();
    fireEvent.click(screen.getByText('VIP', { selector: 'button' }));

    // Act
    fireEvent.click(screen.getByText('Clear Filters'));

    // Assert
    expect(screen.getByText('Bob Dupont')).toBeInTheDocument();
    expect(screen.queryByText('Clear Filters')).not.toBeInTheDocument();
  });

  it('closes the filter panel on a second click', () => {
    // Arrange
    setup();
    openFilters();

    // Act
    fireEvent.click(button('Filters'));

    // Assert
    expect(screen.queryByText('Filter by Category')).not.toBeInTheDocument();
  });

  it('explains an empty result when the filtered category no longer has contacts', () => {
    // Arrange — le contact VIP disparaît après coup (suppression côté App)
    const { rerender } = setup();
    openFilters();
    fireEvent.click(screen.getByText('VIP', { selector: 'button' }));

    // Act
    rerender(<ContactManager {...defaultProps} contacts={contacts.slice(1)} />);

    // Assert
    expect(screen.getByText('Found 0 results')).toBeInTheDocument();
    expect(screen.getByText('Clear filters to see contacts.')).toBeInTheDocument();
    expect(button('Export CSV')).toBeDisabled();
  });

  it('says so when no category is left to filter on', () => {
    // Arrange
    const { rerender } = setup();
    openFilters();

    // Act
    rerender(<ContactManager {...defaultProps} contacts={[]} />);

    // Assert
    expect(screen.getByText('No categories found.')).toBeInTheDocument();
  });
});

describe('ContactManager — CSV export', () => {
  const exportedCsv = async () => {
    fireEvent.click(button('Export CSV'));
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    return blob.text();
  };

  it('writes a header row and one line per contact', async () => {
    // Arrange
    setup();

    // Act
    const csv = await exportedCsv();

    // Assert
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Name,Phone,Category,Address,Status');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe('"Alice Martin","+33612345678","VIP","1 rue de Paris","new"');
  });

  it('defaults the status to new and leaves missing fields empty', async () => {
    // Arrange
    setup();

    // Act
    const csv = await exportedCsv();

    // Assert
    expect(csv.split('\n')[3]).toBe('"Carla Nomad","","   ","","new"');
  });

  it('doubles the quotes inside a value so the file stays parseable', async () => {
    // Arrange
    setup({
      contacts: [
        { id: 'q', name: 'Cabinet "Le Sourire"', phone: '+213555000111', source: 'manual', status: 'new' },
      ],
    });

    // Act
    const csv = await exportedCsv();

    // Assert
    expect(csv.split('\n')[1]).toBe('"Cabinet ""Le Sourire""","+213555000111","","","new"');
  });

  it('exports only the filtered contacts', async () => {
    // Arrange
    setup();
    fireEvent.click(button('Filters'));
    fireEvent.click(screen.getByText('VIP', { selector: 'button' }));

    // Act
    const csv = await exportedCsv();

    // Assert
    expect(csv.split('\n')).toHaveLength(2);
    expect(csv).toContain('Alice Martin');
    expect(csv).not.toContain('Bob Dupont');
  });

  it('downloads a dated file and cleans up the temporary link', async () => {
    // Arrange
    setup();

    // Act
    await exportedCsv();

    // Assert
    expect(anchorClick).toHaveBeenCalled();
    expect(downloadName).toMatch(/^leadsup_contacts_\d{4}-\d{2}-\d{2}\.csv$/);
    expect(document.body.querySelector('a')).toBeNull();
  });
});

describe('ContactManager — CSV import', () => {
  it('opens the file picker from the toolbar', () => {
    // Arrange
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    setup();

    // Act
    fireEvent.click(button('Import CSV'));

    // Assert
    expect(pick).toHaveBeenCalled();
  });

  it('imports the rows of a quoted CSV, skipping the header', async () => {
    // Arrange
    const onImport = vi.fn();
    setup({ onImport });

    // Act
    await importCsv(
      'Name,Phone,Category,Address,Status\n' +
        '"Cabinet Test","+213555000111","Dentiste","12 rue de Test","contacted"\n' +
        '\n' +
        '"Fleuriste, Bis","+213555000222","Fleuriste","3 avenue, Test","Do Not Contact"\n'
    );

    // Assert — la virgule protégée par les guillemets ne coupe pas la colonne
    expect(onImport).toHaveBeenCalledWith([
      {
        id: 'id-1',
        name: 'Cabinet Test',
        phone: '+213555000111',
        category: 'Dentiste',
        address: '12 rue de Test',
        status: 'contacted',
        source: 'manual',
      },
      {
        id: 'id-2',
        name: 'Fleuriste, Bis',
        phone: '+213555000222',
        category: 'Fleuriste',
        address: '3 avenue, Test',
        status: 'do_not_contact',
        source: 'manual',
      },
    ]);
    expect(window.alert).toHaveBeenCalledWith('Successfully imported 2 contacts.');
  });

  it('fills the gaps of a header-less row with sensible defaults', async () => {
    // Arrange
    const onImport = vi.fn();
    setup({ onImport });

    // Act
    await importCsv(',+213555000333');

    // Assert
    expect(onImport).toHaveBeenCalledWith([
      {
        id: 'id-1',
        name: 'Unknown',
        phone: '+213555000333',
        category: 'Imported',
        address: '',
        status: 'new',
        source: 'manual',
      },
    ]);
  });

  it('refuses an unknown status instead of showing a raw translation key', async () => {
    // Arrange — un statut libre casserait l'affichage de la fiche
    const onImport = vi.fn();
    setup({ onImport });

    // Act
    await importCsv('Name,Phone,Category,Address,Status\nCabinet Test,+213555000111,Dentiste,,Prospect chaud');

    // Assert
    expect(onImport.mock.calls[0][0][0].status).toBe('new');
  });

  it('reports zero when the file only holds a header', async () => {
    // Arrange
    const onImport = vi.fn();
    setup({ onImport });

    // Act
    await importCsv('Name,Phone,Category,Address,Status\n');

    // Assert
    expect(onImport).toHaveBeenCalledWith([]);
    expect(window.alert).toHaveBeenCalledWith('Successfully imported 0 contacts.');
  });

  it('ignores an empty file', async () => {
    // Arrange
    const onImport = vi.fn();
    setup({ onImport });

    // Act
    await importCsv('');

    // Assert
    expect(onImport).not.toHaveBeenCalled();
    expect(window.alert).not.toHaveBeenCalled();
  });

  it('does nothing when no import handler is wired', async () => {
    // Arrange
    setup({ onImport: undefined });

    // Act
    await importCsv('Cabinet Test,+213555000111');

    // Assert — le composant n'a même pas ouvert le fichier
    expect(readers).toHaveLength(0);
    expect(window.alert).not.toHaveBeenCalled();
  });

  it('ignores a change event that carries no file', () => {
    // Arrange
    const onImport = vi.fn();
    setup({ onImport });

    // Act
    fireEvent.change(fileInput(), { target: { files: [] } });

    // Assert
    expect(readers).toHaveLength(0);
    expect(onImport).not.toHaveBeenCalled();
  });
});

describe('ContactManager — add contact modal', () => {
  const openModal = () => fireEvent.click(button('Add Contact'));

  it('saves a contact with the typed values', () => {
    // Arrange
    const onImport = vi.fn();
    setup({ onImport });
    openModal();
    fillNewContact({
      name: 'Cabinet Test',
      phone: '+213555000111',
      category: 'Dentiste',
      address: '12 rue de Test',
    });
    fireEvent.change(within(modal()).getByRole('combobox'), { target: { value: 'interested' } });

    // Act
    fireEvent.submit(modal().querySelector('form')!);

    // Assert
    expect(onImport).toHaveBeenCalledWith([
      {
        id: 'id-1',
        name: 'Cabinet Test',
        phone: '+213555000111',
        category: 'Dentiste',
        address: '12 rue de Test',
        source: 'manual',
        status: 'interested',
      },
    ]);
  });

  it('defaults the category to Manual when none is given', () => {
    // Arrange
    const onImport = vi.fn();
    setup({ onImport });
    openModal();
    fillNewContact({ name: 'Cabinet Test' });

    // Act
    fireEvent.submit(modal().querySelector('form')!);

    // Assert
    expect(onImport.mock.calls[0][0][0]).toMatchObject({ category: 'Manual', status: 'new', phone: '' });
  });

  it('closes the modal and empties the form after saving', () => {
    // Arrange
    setup();
    openModal();
    fillNewContact({ name: 'Cabinet Test' });

    // Act
    fireEvent.submit(modal().querySelector('form')!);

    // Assert
    expect(screen.queryByPlaceholderText('ex: John Doe')).not.toBeInTheDocument();
    openModal();
    expect(screen.getByPlaceholderText('ex: John Doe')).toHaveValue('');
  });

  it('refuses to save a contact without a name', () => {
    // Arrange
    const onImport = vi.fn();
    setup({ onImport });
    openModal();

    // Act
    fireEvent.submit(modal().querySelector('form')!);

    // Assert — la modale reste ouverte pour corriger
    expect(onImport).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText('ex: John Doe')).toBeInTheDocument();
  });

  it('does not crash when no import handler is wired', () => {
    // Arrange
    setup({ onImport: undefined });
    openModal();
    fillNewContact({ name: 'Cabinet Test' });

    // Act
    fireEvent.submit(modal().querySelector('form')!);

    // Assert
    expect(screen.getByPlaceholderText('ex: John Doe')).toBeInTheDocument();
  });

  it('closes the modal from the Cancel button', () => {
    // Arrange
    setup();
    openModal();

    // Act
    fireEvent.click(screen.getByText('Cancel'));

    // Assert
    expect(screen.queryByPlaceholderText('ex: John Doe')).not.toBeInTheDocument();
  });

  it('closes the modal from the header cross', () => {
    // Arrange
    setup();
    openModal();

    // Act
    fireEvent.click(modal().querySelectorAll('button')[0]);

    // Assert
    expect(screen.queryByPlaceholderText('ex: John Doe')).not.toBeInTheDocument();
  });
});

describe('ContactManager — localisation', () => {
  it('renders in French', () => {
    // Arrange & Act
    setup({ lang: 'fr', t: (key, params) => t('fr', key, params) });

    // Assert
    expect(screen.getByText('Mes Contacts')).toBeInTheDocument();
    expect(screen.getByText('Importer CSV')).toBeInTheDocument();
    expect(within(card('Carla Nomad')).getByText('Aucune adresse')).toBeInTheDocument();
  });

  it('renders in Arabic', () => {
    // Arrange & Act
    setup({ lang: 'ar', t: (key, params) => t('ar', key, params) });

    // Assert
    expect(screen.getByText('جهات اتصالي')).toBeInTheDocument();
    expect(screen.getByText('استيراد CSV')).toBeInTheDocument();
  });

  it('translates the filter panel', () => {
    // Arrange
    setup({ lang: 'fr', t: (key, params) => t('fr', key, params) });

    // Act
    fireEvent.click(button('Filtres'));

    // Assert
    expect(screen.getByText('Filtrer par catégorie')).toBeInTheDocument();
    expect(screen.getByText('Non classé', { selector: 'button' })).toBeInTheDocument();
  });
});
