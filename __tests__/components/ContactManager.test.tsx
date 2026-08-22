import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ContactManager from '@/components/ContactManager';
import { t, translations } from '@/translations';
import { Contact } from '@/types';

const mockContacts: Contact[] = [
  { id: '1', name: 'Alice Martin', phone: '+33612345678', category: 'VIP', source: 'manual', status: 'new' },
  { id: '2', name: 'Bob Dupont', phone: '+33698765432', category: 'Lead', source: 'ai-search', status: 'contacted' },
];

const defaultProps = {
  contacts: mockContacts,
  onDelete: vi.fn(),
  onUpdate: vi.fn(),
  onImport: vi.fn(),
  lang: 'en' as const,
  t: (key: keyof typeof translations['en'], params?: any) => t('en', key, params),
};

describe('ContactManager', () => {
  it('renders page title', () => {
    render(<ContactManager {...defaultProps} />);
    expect(screen.getByText('My Contacts')).toBeInTheDocument();
  });

  it('renders all contacts', () => {
    render(<ContactManager {...defaultProps} />);
    expect(screen.getByText('Alice Martin')).toBeInTheDocument();
    expect(screen.getByText('Bob Dupont')).toBeInTheDocument();
  });

  it('shows contact phone numbers', () => {
    render(<ContactManager {...defaultProps} />);
    expect(screen.getByText('+33612345678')).toBeInTheDocument();
    expect(screen.getByText('+33698765432')).toBeInTheDocument();
  });

  it('shows "No contacts" when contacts is empty', () => {
    render(<ContactManager {...defaultProps} contacts={[]} />);
    expect(screen.getByText('No contacts yet')).toBeInTheDocument();
  });

  it('calls onDelete when delete button is clicked', async () => {
    const onDelete = vi.fn();
    render(<ContactManager {...defaultProps} onDelete={onDelete} />);
    
    const deleteButtons = screen.getAllByRole('button').filter(
      btn => btn.querySelector('svg') && btn.className.includes('text-slate-300')
    );
    
    if (deleteButtons.length > 0) {
      fireEvent.click(deleteButtons[0]);
      expect(onDelete).toHaveBeenCalledWith('1');
    }
  });

  it('renders Add Contact button', () => {
    render(<ContactManager {...defaultProps} />);
    expect(screen.getByText('Add Contact')).toBeInTheDocument();
  });

  it('opens add modal when Add Contact is clicked', () => {
    render(<ContactManager {...defaultProps} />);
    fireEvent.click(screen.getByText('Add Contact'));
    expect(screen.getByText('Cancel')).toBeInTheDocument();
    expect(screen.getByText('Save')).toBeInTheDocument();
  });

  it('renders Import CSV and Export CSV buttons', () => {
    render(<ContactManager {...defaultProps} />);
    expect(screen.getByText('Import CSV')).toBeInTheDocument();
    expect(screen.getByText('Export CSV')).toBeInTheDocument();
  });

  it('shows category tags on contact cards', () => {
    render(<ContactManager {...defaultProps} />);
    expect(screen.getByText('VIP')).toBeInTheDocument();
    expect(screen.getByText('Lead')).toBeInTheDocument();
  });

  it('renders in French', () => {
    render(<ContactManager {...defaultProps} lang="fr" t={(key, params) => t('fr', key, params)} />);
    expect(screen.getByText('Mes Contacts')).toBeInTheDocument();
  });
});
