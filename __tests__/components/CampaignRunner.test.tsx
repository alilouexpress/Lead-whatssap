import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ComponentProps } from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import CampaignRunner from '@/components/CampaignRunner';
import { t, translations } from '@/translations';
import { Contact, Language } from '@/types';

// Le composant appelle Gemini pour la réécriture : on isole la suite du réseau.
const { improveMessage } = vi.hoisted(() => ({ improveMessage: vi.fn() }));

vi.mock('@/services/geminiService', () => ({
  improveMessage,
  findBusinessLeads: vi.fn(async () => []),
}));

/** Un octet de plus que la limite appliquée par le composant. */
const OVERSIZE_BYTES = 2 * 1024 * 1024 + 1;

const contacts: Contact[] = [
  { id: 'c1', name: 'Alice', phone: '+213555000111', source: 'manual', status: 'new' },
  { id: 'c2', name: 'Bob', phone: '+213555000222', source: 'manual', status: 'new' },
];

const makeProps = (overrides: Partial<ComponentProps<typeof CampaignRunner>> = {}) => ({
  contacts,
  onUpdateContact: vi.fn(),
  lang: 'en' as const,
  t: (key: keyof typeof translations['en'], params?: Record<string, string | number>) => t('en', key, params),
  ...overrides,
});

/** Monte le composant dans la langue demandée. */
const setup = (lang: Language = 'en', overrides: Partial<ComponentProps<typeof CampaignRunner>> = {}) =>
  render(
    <CampaignRunner
      {...makeProps({ lang, t: (key, params) => t(lang, key, params), ...overrides })}
    />
  );

const defineOn = (target: object, key: string, value: unknown) =>
  Object.defineProperty(target, key, { value, configurable: true, writable: true });

/** Le libellé est parfois dans un <span> : on remonte au bouton cliquable. */
const button = (label: string) => screen.getByText(label).closest('button')!;

const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;

/** La ligne cliquable d'un destinataire dans la liste de sélection. */
const recipientRow = (name: string) => screen.getByText(name).closest('.cursor-pointer') as HTMLElement;

/** Remplit le message puis démarre la file d'attente. */
const startQueue = (message = 'Hello {name}', lang: Language = 'en') => {
  const textarea = screen.getByPlaceholderText(/Hello \{name\}/);
  fireEvent.change(textarea, { target: { value: message } });
  fireEvent.click(screen.getByText(t(lang, 'startQueue')));
};

/**
 * Lit un compteur du récapitulatif final. Les libellés « Sent » / « Skipped »
 * apparaissent aussi comme badges de ligne : on ne garde que celui du
 * récapitulatif (libellé en majuscules) et on lit le nombre qui le précède.
 */
const summaryCount = (label: string): string | undefined => {
  const summaryLabel = screen
    .getAllByText(label)
    .find(element => element.className.includes('uppercase'));

  return summaryLabel?.previousElementSibling?.textContent ?? undefined;
};

const imageFile = (name = 'photo.png') => new File(['PNGDATA'], name, { type: 'image/png' });
const pdfFile = (name = 'devis.pdf') => new File(['%PDF-1.4'], name, { type: 'application/pdf' });

/** Un fichier dont seule la taille déclarée dépasse la limite. */
const oversizeFile = () => {
  const file = new File(['x'], 'video.mp4', { type: 'video/mp4' });
  defineOn(file, 'size', OVERSIZE_BYTES);
  return file;
};

let createObjectURL: ReturnType<typeof vi.fn>;
let downloadName: string | null;
/** Les FileReader créés par le composant, dans l'ordre : voir attach. */
let readers: FileReader[];

/**
 * Dépose un fichier dans l'input caché et attend la fin de lecture.
 * On s'accroche à `loadend`, déclenché après le `onload` du composant : pas de
 * délai arbitraire, donc pas d'instabilité quand la machine est chargée.
 */
const attach = async (file: File) => {
  const started = readers.length;
  fireEvent.change(fileInput(), { target: { files: [file] } });

  const reader = readers[started];
  if (!reader) return; // le composant a refusé le fichier sans l'ouvrir

  await act(async () => {
    await new Promise<void>(resolve => reader.addEventListener('loadend', () => resolve()));
  });
};

/** Contenu du CSV remis à l'utilisateur par le bouton de téléchargement. */
const downloadedCsv = async (lang: Language = 'en') => {
  fireEvent.click(screen.getByText(t(lang, 'downloadReport')));
  const blob = createObjectURL.mock.calls[0][0] as Blob;
  return blob.text();
};

beforeEach(() => {
  vi.clearAllMocks();
  downloadName = null;

  improveMessage.mockImplementation(async (text: string) => `improved: ${text}`);

  // On garde la vraie lecture, on note juste l'instance pour pouvoir l'attendre.
  readers = [];
  const readAsDataURL = FileReader.prototype.readAsDataURL;
  vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function (this: FileReader, blob: Blob) {
    readers.push(this);
    return readAsDataURL.call(this, blob);
  });

  createObjectURL = vi.fn(() => 'blob:stub');
  // jsdom n'implémente pas les URL d'objets : on les pose sans casser `new URL`.
  defineOn(URL, 'createObjectURL', createObjectURL);
  defineOn(URL, 'revokeObjectURL', vi.fn());

  // Le rapport est téléchargé via un <a> temporaire : on capture son attribut download.
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloadName = this.getAttribute('download');
  });

  // Identifiants déterministes pour les pièces jointes ajoutées.
  let sequence = 0;
  defineOn(crypto, 'randomUUID', vi.fn(() => `att-${++sequence}`));

  vi.spyOn(window, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CampaignRunner — setup step', () => {
  it('renders the campaign creation form first', () => {
    // Arrange & Act
    render(<CampaignRunner {...makeProps()} />);

    // Assert
    expect(screen.getByText('Create Bulk Campaign')).toBeInTheDocument();
    expect(screen.getByText('Start Campaign Queue')).toBeInTheDocument();
  });

  it('preselects every contact as a recipient', () => {
    // Arrange & Act
    render(<CampaignRunner {...makeProps()} />);

    // Assert — le bouton bascule sur "Deselect All" quand tout est coché
    expect(screen.getByText('Deselect All')).toBeInTheDocument();
    expect(screen.getByText('Recipients (2)')).toBeInTheDocument();
  });

  it('stays on the setup step when the message is empty', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act — clic sans avoir saisi de message
    fireEvent.click(screen.getByText('Start Campaign Queue'));

    // Assert
    expect(screen.getByText('Create Bulk Campaign')).toBeInTheDocument();
    expect(screen.queryByText('Campaign Mode')).not.toBeInTheDocument();
  });

  it('enters campaign mode once a message is provided', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act
    startQueue();

    // Assert
    expect(screen.getByText('Campaign Mode')).toBeInTheDocument();
    expect(screen.getByText('Contact 1 of 2')).toBeInTheDocument();
  });

  it('invites the user to add contacts when the list is empty', () => {
    // Arrange & Act
    setup('en', { contacts: [] });

    // Assert
    expect(screen.getByText('No contacts yet')).toBeInTheDocument();
    expect(screen.getByText('Recipients (0)')).toBeInTheDocument();
  });

  it('shows the phone placeholder for a recipient without a number', () => {
    // Arrange & Act — même repli que LeadFinder pour un téléphone manquant
    setup('en', { contacts: [{ id: 'c9', name: 'Sans Numéro', phone: '', source: 'manual' }] });

    // Assert
    expect(screen.getByText(t('en', 'noPhone'))).toBeInTheDocument();
  });
});

describe('CampaignRunner — recipient selection', () => {
  it('drops a contact from the recipients when its row is clicked', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act
    fireEvent.click(recipientRow('Alice'));

    // Assert
    expect(screen.getByText('Recipients (1)')).toBeInTheDocument();
    expect(screen.getByText('Select All')).toBeInTheDocument();
  });

  it('puts a contact back when its row is clicked twice', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act
    fireEvent.click(recipientRow('Alice'));
    fireEvent.click(recipientRow('Alice'));

    // Assert
    expect(screen.getByText('Recipients (2)')).toBeInTheDocument();
    expect(screen.getByText('Deselect All')).toBeInTheDocument();
  });

  it('clears then restores the whole recipient list', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act
    fireEvent.click(screen.getByText('Deselect All'));

    // Assert
    expect(screen.getByText('Recipients (0)')).toBeInTheDocument();

    // Act
    fireEvent.click(screen.getByText('Select All'));

    // Assert
    expect(screen.getByText('Recipients (2)')).toBeInTheDocument();
  });

  it('refuses to start a campaign without a single recipient', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    fireEvent.click(screen.getByText('Deselect All'));

    // Act — le message est bien saisi, seule la sélection est vide
    startQueue();

    // Assert
    expect(screen.getByText('Create Bulk Campaign')).toBeInTheDocument();
    expect(screen.queryByText('Campaign Mode')).not.toBeInTheDocument();
  });

  it('queues only the selected contacts', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    fireEvent.click(recipientRow('Alice'));

    // Act
    startQueue();

    // Assert — Alice a été retirée de la file
    expect(screen.getByText('Contact 1 of 1')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
  });
});

describe('CampaignRunner — AI rewrite', () => {
  const typeMessage = (value: string) =>
    fireEvent.change(screen.getByPlaceholderText(/Hello \{name\}/), { target: { value } });

  it('replaces the message with the AI rewrite', async () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    typeMessage('Bonjour');

    // Act
    fireEvent.click(button('Professional'));

    // Assert
    expect(await screen.findByDisplayValue('improved: Bonjour')).toBeInTheDocument();
    expect(improveMessage).toHaveBeenCalledWith('Bonjour', 'professional');
  });

  it('forwards the tone of each rewrite button', async () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act & Assert — chaque bouton porte son propre ton
    for (const tone of ['professional', 'friendly', 'persuasive'] as const) {
      typeMessage(`texte ${tone}`);
      fireEvent.click(button(t('en', tone)));

      await screen.findByDisplayValue(`improved: texte ${tone}`);
      expect(improveMessage).toHaveBeenLastCalledWith(`texte ${tone}`, tone);
    }
  });

  it('keeps the rewrite buttons disabled while the message is empty', () => {
    // Arrange & Act
    render(<CampaignRunner {...makeProps()} />);

    // Assert
    expect(button('Professional')).toBeDisabled();
    expect(button('Friendly')).toBeDisabled();
    expect(button('Persuasive')).toBeDisabled();
  });

  it('ignores a rewrite request for a whitespace-only message', () => {
    // Arrange — le bouton est actif car le champ n'est pas vide au sens strict
    render(<CampaignRunner {...makeProps()} />);
    typeMessage('   ');

    // Act
    fireEvent.click(button('Professional'));

    // Assert — inutile d'appeler l'IA pour des espaces
    expect(improveMessage).not.toHaveBeenCalled();
  });

  it('shows the rewriting indicator until the AI answers', async () => {
    // Arrange
    let finish: (value: string) => void = () => {};
    improveMessage.mockImplementation(() => new Promise<string>(resolve => { finish = resolve; }));
    render(<CampaignRunner {...makeProps()} />);
    typeMessage('Bonjour');

    // Act
    fireEvent.click(button('Professional'));

    // Assert — pendant l'appel, l'utilisateur ne peut pas relancer
    expect(screen.getByText('Rewriting...')).toBeInTheDocument();
    expect(button('Friendly')).toBeDisabled();

    // Act
    await act(async () => { finish('Bonjour, madame.'); });

    // Assert
    expect(screen.getByText('AI Magic Rewrite')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Bonjour, madame.')).toBeInTheDocument();
  });

  it('keeps the original message when the AI call throws', async () => {
    // Arrange
    improveMessage.mockRejectedValue(new Error('service indisponible'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<CampaignRunner {...makeProps()} />);
    typeMessage('Bonjour');

    // Act
    fireEvent.click(button('Professional'));

    // Assert — l'échec est tracé, la saisie conservée et l'écran redevient utilisable
    await waitFor(() => expect(errorSpy).toHaveBeenCalledWith(expect.any(Error)));
    expect(screen.getByDisplayValue('Bonjour')).toBeInTheDocument();
    expect(screen.getByText('AI Magic Rewrite')).toBeInTheDocument();
    expect(button('Professional')).not.toBeDisabled();
  });
});

describe('CampaignRunner — attachments', () => {
  it('lists a picked image with its preview', async () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act
    await attach(imageFile());

    // Assert
    expect(screen.getByText('photo.png')).toBeInTheDocument();
    expect(screen.getByAltText('preview')).toHaveAttribute(
      'src',
      expect.stringContaining('data:image/png;base64,')
    );
  });

  it('labels a PDF as a document', async () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act
    await attach(pdfFile());

    // Assert
    expect(screen.getByText('devis.pdf')).toBeInTheDocument();
    expect(screen.getByText('document')).toBeInTheDocument();
    expect(screen.queryByAltText('preview')).not.toBeInTheDocument();
  });

  it('refuses a file heavier than the 2MB limit', async () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act
    await attach(oversizeFile());

    // Assert — le fichier n'est même pas ouvert
    expect(readers).toHaveLength(0);
    expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('2MB'));
    expect(screen.queryByText('video.mp4')).not.toBeInTheDocument();
  });

  it('ignores a change event that carries no file', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act
    fireEvent.change(fileInput(), { target: { files: [] } });

    // Assert
    expect(readers).toHaveLength(0);
    expect(screen.getByText('Upload Image/PDF')).toBeInTheDocument();
  });

  it('drops an attachment on demand', async () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    await attach(pdfFile());

    // Act — la corbeille est le seul bouton de la ligne
    fireEvent.click(screen.getByText('devis.pdf').closest('.bg-slate-50')!.querySelector('button')!);

    // Assert
    expect(screen.queryByText('devis.pdf')).not.toBeInTheDocument();
    expect(screen.getByText('Upload Image/PDF')).toBeInTheDocument();
  });

  it('opens the file picker from the button and from the drop zone', () => {
    // Arrange
    const pickerClick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    render(<CampaignRunner {...makeProps()} />);

    // Act
    fireEvent.click(screen.getByText('Add Attachment'));
    fireEvent.click(screen.getByText('Upload Image/PDF').closest('div')!);

    // Assert
    expect(pickerClick).toHaveBeenCalledTimes(2);
  });

  it('clears the input so the same file can be picked twice', async () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act — sans remise à zéro, le second change ne partirait jamais
    await attach(imageFile());
    await attach(imageFile());

    // Assert
    expect(screen.getAllByText('photo.png')).toHaveLength(2);
    expect(fileInput().value).toBe('');
  });
});

describe('CampaignRunner — running step', () => {
  it('builds a wa.me link carrying the personalised message', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act
    startQueue('Hello {name}');

    // Assert — le + du numéro est retiré et le message encodé
    expect(screen.getByText('Send & Next')).toHaveAttribute(
      'href',
      'https://wa.me/213555000111?text=Hello%20Alice'
    );
  });

  it('marks the current contact as contacted when sending', () => {
    // Arrange
    const onUpdateContact = vi.fn();
    render(<CampaignRunner {...makeProps({ onUpdateContact })} />);
    startQueue();

    // Act
    fireEvent.click(screen.getByText('Send & Next'));

    // Assert
    expect(onUpdateContact).toHaveBeenCalledWith('c1', { status: 'contacted' });
  });

  it('advances to the next contact after sending', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    startQueue();

    // Act
    fireEvent.click(screen.getByText('Send & Next'));

    // Assert
    expect(screen.getByText('Contact 2 of 2')).toBeInTheDocument();
  });

  it('does not notify the parent when skipping a contact', () => {
    // Arrange
    const onUpdateContact = vi.fn();
    render(<CampaignRunner {...makeProps({ onUpdateContact })} />);
    startQueue();

    // Act
    fireEvent.click(screen.getByText('Skip'));

    // Assert — un contact ignoré ne doit pas être marqué comme contacté
    expect(onUpdateContact).not.toHaveBeenCalled();
    expect(screen.getByText('Contact 2 of 2')).toBeInTheDocument();
  });

  it('keeps the sent and skipped tallies independent per queue entry', () => {
    // Arrange — verrouille le comportement après le passage à des mises à jour
    // immuables : chaque entrée garde son propre statut.
    render(<CampaignRunner {...makeProps()} />);
    startQueue();

    // Act — le premier est envoyé, le second ignoré
    fireEvent.click(screen.getByText('Send & Next'));
    fireEvent.click(screen.getByText('Skip'));

    // Assert — le récapitulatif final doit compter 1 de chaque
    expect(screen.getByText('Campaign Completed!')).toBeInTheDocument();
    expect(summaryCount('Sent')).toBe('1');
    expect(summaryCount('Skipped')).toBe('1');
  });

  it('shows the completion summary only after the whole queue is processed', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    startQueue();

    // Act — un seul contact traité sur deux
    fireEvent.click(screen.getByText('Send & Next'));

    // Assert
    expect(screen.queryByText('Campaign Completed!')).not.toBeInTheDocument();
  });

  it('walks back to a contact already processed', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    startQueue();
    fireEvent.click(screen.getByText('Send & Next'));

    // Act
    fireEvent.click(button('Previous'));

    // Assert
    expect(screen.getByText('Contact 1 of 2')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('blocks the previous button on the first contact', () => {
    // Arrange & Act
    render(<CampaignRunner {...makeProps()} />);
    startQueue();

    // Assert
    expect(button('Previous')).toBeDisabled();
  });

  it('returns to the setup step when leaving the campaign', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    startQueue();

    // Act
    fireEvent.click(screen.getByText('Exit Campaign'));

    // Assert
    expect(screen.getByText('Create Bulk Campaign')).toBeInTheDocument();
  });

  it('refuses to send to a contact without a usable phone number', () => {
    // Arrange
    const noPhone: Contact[] = [
      { id: 'c9', name: 'Sans Numéro', phone: '', source: 'manual', status: 'new' },
    ];
    const onUpdateContact = vi.fn();
    render(<CampaignRunner {...makeProps({ contacts: noPhone, onUpdateContact })} />);
    startQueue();

    // Assert — le bouton d'envoi est remplacé par un avertissement
    expect(screen.getByText('Invalid Phone')).toBeInTheDocument();
    expect(screen.queryByText('Send & Next')).not.toBeInTheDocument();
    expect(screen.getByText(t('en', 'noPhone'))).toBeInTheDocument();
    expect(onUpdateContact).not.toHaveBeenCalled();
  });

  it('reminds the user that attachments have to be dropped by hand', async () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    await attach(imageFile());
    await attach(pdfFile());

    // Act
    startQueue();

    // Assert — un aperçu par pièce jointe, image comme document
    const notice = screen.getByText(/cannot be sent automatically/).closest('.bg-yellow-50')!;
    expect(notice.querySelectorAll('.w-16')).toHaveLength(2);
    expect(screen.getByAltText('att')).toHaveAttribute(
      'src',
      expect.stringContaining('data:image/png;base64,')
    );
  });

  it('hides the attachment reminder when nothing is attached', () => {
    // Arrange & Act
    render(<CampaignRunner {...makeProps()} />);
    startQueue();

    // Assert
    expect(screen.queryByText(/cannot be sent automatically/)).not.toBeInTheDocument();
  });
});

describe('CampaignRunner — report', () => {
  /** Traite la file en entier : le premier envoyé, le suivant ignoré. */
  const completeQueue = () => {
    startQueue();
    fireEvent.click(screen.getByText('Send & Next'));
    if (screen.queryByText('Skip')) fireEvent.click(screen.getByText('Skip'));
  };

  it('lists every processed contact with its outcome', () => {
    // Arrange & Act
    render(<CampaignRunner {...makeProps()} />);
    completeQueue();

    // Assert
    expect(screen.getByText('Detailed Report')).toBeInTheDocument();
    expect(screen.getByText('+213555000111')).toBeInTheDocument();
    expect(screen.getByText('+213555000222')).toBeInTheDocument();
  });

  it('writes a header row and one line per processed contact', async () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    completeQueue();

    // Act
    const csv = await downloadedCsv();

    // Assert
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Name,Phone,Result');
    expect(lines[1]).toBe('"Alice","+213555000111","sent"');
    expect(lines[2]).toBe('"Bob","+213555000222","skipped"');
    expect(lines).toHaveLength(3);
  });

  it('names the file after the day it was generated', async () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    completeQueue();

    // Act
    await downloadedCsv();

    // Assert
    expect(downloadName).toMatch(/^campaign_report_\d{4}-\d{2}-\d{2}\.csv$/);
  });

  it('doubles the quotes inside a name so the file stays parseable', async () => {
    // Arrange
    setup('en', {
      contacts: [
        { id: 'q', name: 'Cabinet "Le Sourire"', phone: '+213555000111', source: 'manual', status: 'new' },
      ],
    });
    completeQueue();

    // Act
    const csv = await downloadedCsv();

    // Assert
    expect(csv.split('\n')[1]).toBe('"Cabinet ""Le Sourire""","+213555000111","sent"');
  });
});

describe('CampaignRunner — status badge', () => {
  it('starts as a draft', () => {
    // Arrange & Act
    render(<CampaignRunner {...makeProps()} />);

    // Assert
    expect(screen.getByText('Draft')).toBeInTheDocument();
  });

  it('switches to sending once the queue starts', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);

    // Act
    startQueue();

    // Assert
    expect(screen.getByText('Sending')).toBeInTheDocument();
    expect(screen.queryByText('Draft')).not.toBeInTheDocument();
  });

  it('switches to completed once the last contact is handled', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    startQueue();

    // Act
    fireEvent.click(screen.getByText('Send & Next'));
    fireEvent.click(screen.getByText('Send & Next'));

    // Assert
    expect(screen.getByText('Completed')).toBeInTheDocument();
  });

  it('goes back to draft after leaving the campaign', () => {
    // Arrange
    render(<CampaignRunner {...makeProps()} />);
    startQueue();

    // Act
    fireEvent.click(screen.getByText('Exit Campaign'));

    // Assert
    expect(screen.getByText('Draft')).toBeInTheDocument();
  });
});

describe('CampaignRunner — localisation', () => {
  it('renders the setup step in French', () => {
    // Arrange & Act
    setup('fr');

    // Assert
    expect(screen.getByText(t('fr', 'createCampaign'))).toBeInTheDocument();
    expect(screen.getByText(t('fr', 'dropFiles'))).toBeInTheDocument();
  });

  it('translates the oversize warning', async () => {
    // Arrange
    setup('fr');

    // Act
    await attach(oversizeFile());

    // Assert — la limite était codée en dur en anglais
    expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('2 Mo'));
  });

  it('translates the report table headers', () => {
    // Arrange
    setup('fr');

    // Act
    startQueue('Bonjour {name}', 'fr');
    fireEvent.click(screen.getByText(t('fr', 'sendNext')));
    fireEvent.click(screen.getByText(t('fr', 'skip')));

    // Assert
    expect(screen.getByText(t('fr', 'campaignCompleted'))).toBeInTheDocument();
    expect(screen.getByText(t('fr', 'nameLabel'))).toBeInTheDocument();
    expect(screen.getByText(t('fr', 'phoneLabel'))).toBeInTheDocument();
    expect(screen.getByText(t('fr', 'status'))).toBeInTheDocument();
  });

  it('renders the queue card in Arabic', () => {
    // Arrange
    setup('ar');

    // Act
    startQueue('مرحبا {name}', 'ar');

    // Assert
    expect(screen.getByText(t('ar', 'campaignMode'))).toBeInTheDocument();
    expect(screen.getByText(t('ar', 'preview'))).toBeInTheDocument();
  });
});
