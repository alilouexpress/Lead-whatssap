import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Dashboard from '@/components/Dashboard';
import { t, translations } from '@/translations';
import { Contact } from '@/types';

const defaultProps = {
  contacts: [] as Contact[],
  lang: 'en' as const,
  t: (key: keyof typeof translations['en'], params?: any) => t('en', key, params),
  onNavigate: vi.fn(),
};

describe('Dashboard', () => {
  it('renders welcome message', () => {
    render(<Dashboard {...defaultProps} />);
    expect(screen.getByText('Welcome back')).toBeInTheDocument();
  });

  it('renders overview text', () => {
    render(<Dashboard {...defaultProps} />);
    expect(screen.getByText('Here is your campaign overview.')).toBeInTheDocument();
  });

  it('shows total contacts count', () => {
    render(<Dashboard {...defaultProps} contacts={[]} />);
    const statCards = screen.getAllByText('0');
    expect(statCards.length).toBeGreaterThan(0);
  });

  it('shows correct contact count when contacts exist', () => {
    const contacts: Contact[] = [
      { id: '1', name: 'Alice', phone: '123', source: 'manual' },
      { id: '2', name: 'Bob', phone: '456', source: 'manual' },
      { id: '3', name: 'Charlie', phone: '789', source: 'manual' },
    ];
    render(<Dashboard {...defaultProps} contacts={contacts} />);
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('renders stat cards', () => {
    render(<Dashboard {...defaultProps} />);
    expect(screen.getByText('Total Contacts')).toBeInTheDocument();
    expect(screen.getByText('Campaigns Sent')).toBeInTheDocument();
    expect(screen.getByText('Success Rate')).toBeInTheDocument();
    expect(screen.getByText('Time Saved')).toBeInTheDocument();
  });

  it('shows "No recent activity" when contacts is empty', () => {
    render(<Dashboard {...defaultProps} />);
    expect(screen.getByText('No recent activity.')).toBeInTheDocument();
  });

  it('shows recent contacts names', () => {
    const contacts: Contact[] = [
      { id: '1', name: 'Alice', phone: '123', source: 'manual' },
    ];
      render(<Dashboard {...defaultProps} contacts={contacts} />);
    expect(screen.getByText(/Alice/)).toBeInTheDocument();
  });

  it('calls onNavigate when "Start Searching" is clicked', () => {
    const onNavigate = vi.fn();
    render(<Dashboard {...defaultProps} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByText('Start Searching'));
    expect(onNavigate).toHaveBeenCalledWith('finder');
  });

  it('renders in French', () => {
    render(<Dashboard {...defaultProps} lang="fr" t={(key, params) => t('fr', key, params)} />);
    expect(screen.getByText('Bon retour')).toBeInTheDocument();
  });
});
