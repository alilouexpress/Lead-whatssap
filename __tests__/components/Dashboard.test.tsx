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
    expect(screen.getByText('Messages Sent')).toBeInTheDocument();
    expect(screen.getByText('Success Rate')).toBeInTheDocument();
    expect(screen.getByText('Time Saved')).toBeInTheDocument();
  });

  it('shows a dash instead of a fabricated success rate before anything is sent', () => {
    // Arrange
    const contacts: Contact[] = [
      { id: '1', name: 'Alice', phone: '123', source: 'manual', status: 'new' },
    ];

    // Act
    render(<Dashboard {...defaultProps} contacts={contacts} />);

    // Assert
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('100%')).not.toBeInTheDocument();
  });

  it('derives messages sent and success rate from contact statuses', () => {
    // Arrange — 4 contacted, 2 of which replied positively
    const contacts: Contact[] = [
      { id: '1', name: 'Alice', phone: '111', source: 'manual', status: 'contacted' },
      { id: '2', name: 'Bob', phone: '222', source: 'manual', status: 'contacted' },
      { id: '3', name: 'Charlie', phone: '333', source: 'manual', status: 'interested' },
      { id: '4', name: 'Dina', phone: '444', source: 'manual', status: 'converted' },
      { id: '5', name: 'Emile', phone: '555', source: 'manual', status: 'new' },
    ];

    // Act
    render(<Dashboard {...defaultProps} contacts={contacts} />);

    // Assert
    expect(screen.getByText('5')).toBeInTheDocument(); // total contacts
    expect(screen.getByText('4')).toBeInTheDocument(); // messages sent
    expect(screen.getByText('50%')).toBeInTheDocument(); // success rate
    expect(screen.getByText('3m')).toBeInTheDocument(); // 4 x 45 s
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
