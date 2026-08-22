import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Sidebar from '@/components/Sidebar';
import { t, translations } from '@/translations';

const defaultProps = {
  currentView: 'dashboard' as const,
  onChangeView: vi.fn(),
  lang: 'en' as const,
  t: (key: keyof typeof translations['en']) => t('en', key),
};

describe('Sidebar', () => {
  it('renders the app title', () => {
    render(<Sidebar {...defaultProps} />);
    expect(screen.getByText('LeadsUp')).toBeInTheDocument();
  });

  it('renders all navigation items', () => {
    render(<Sidebar {...defaultProps} />);
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Lead Finder')).toBeInTheDocument();
    expect(screen.getByText('Contacts')).toBeInTheDocument();
    expect(screen.getByText('Bulk Sender')).toBeInTheDocument();
    expect(screen.getByText('WhatsApp')).toBeInTheDocument();
  });

  it('renders settings button', () => {
    render(<Sidebar {...defaultProps} />);
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('calls onChangeView when a nav item is clicked', () => {
    const onChangeView = vi.fn();
    render(<Sidebar {...defaultProps} onChangeView={onChangeView} />);

    fireEvent.click(screen.getByText('Contacts'));
    expect(onChangeView).toHaveBeenCalledWith('contacts');
  });

  it('calls onChangeView with settings when settings is clicked', () => {
    const onChangeView = vi.fn();
    render(<Sidebar {...defaultProps} onChangeView={onChangeView} />);

    fireEvent.click(screen.getByText('Settings'));
    expect(onChangeView).toHaveBeenCalledWith('settings');
  });

  it('shows NEW badge on WhatsApp item', () => {
    render(<Sidebar {...defaultProps} />);
    expect(screen.getByText('NEW')).toBeInTheDocument();
  });

  it('highlights the active view', () => {
    render(<Sidebar {...defaultProps} currentView="finder" />);
    const finderButton = screen.getByText('Lead Finder').closest('button');
    expect(finderButton).toHaveClass('bg-teal-600');
  });

  it('renders in French when lang is fr', () => {
    render(<Sidebar {...defaultProps} lang="fr" t={(key) => t('fr', key)} />);
    expect(screen.getByText('Tableau de bord')).toBeInTheDocument();
    expect(screen.getByText('Recherche')).toBeInTheDocument();
    expect(screen.getByText('Paramètres')).toBeInTheDocument();
  });
});
