import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import LeadFinder from '@/components/LeadFinder';
import { t, translations } from '@/translations';

vi.mock('@/services/geminiService', () => ({
  findBusinessLeads: vi.fn(),
}));

const defaultProps = {
  onAddContacts: vi.fn(),
  lang: 'en' as const,
  t: (key: keyof typeof translations['en'], params?: any) => t('en', key, params),
};

describe('LeadFinder', () => {
  beforeEach(() => {
    (globalThis as any).L = {
      map: vi.fn(() => ({
        setView: vi.fn().mockReturnThis(),
        getCenter: vi.fn(() => ({ lat: 48.8566, lng: 2.3522 })),
        getZoom: vi.fn(() => 13),
        flyTo: vi.fn(),
        on: vi.fn(),
        addTo: vi.fn().mockReturnThis(),
      })),
      tileLayer: vi.fn(() => ({
        addTo: vi.fn().mockReturnThis(),
      })),
      divIcon: vi.fn(() => ({})),
      marker: vi.fn(() => ({
        addTo: vi.fn().mockReturnThis(),
        setLatLng: vi.fn(),
      })),
    };
  });

  it('renders the page title', () => {
    render(<LeadFinder {...defaultProps} />);
    expect(screen.getByText('Find New Leads')).toBeInTheDocument();
  });

  it('renders the description', () => {
    render(<LeadFinder {...defaultProps} />);
    expect(screen.getByText('Use AI to discover business contacts using the Map for precision.')).toBeInTheDocument();
  });

  it('renders search input with placeholder', () => {
    render(<LeadFinder {...defaultProps} />);
    expect(screen.getByPlaceholderText('Business type (e.g., Dentist, Florist)')).toBeInTheDocument();
  });

  it('renders location input with placeholder', () => {
    render(<LeadFinder {...defaultProps} />);
    expect(screen.getByPlaceholderText('City or Area (e.g., New York, London)')).toBeInTheDocument();
  });

  it('renders search button', () => {
    render(<LeadFinder {...defaultProps} />);
    expect(screen.getByText('Search')).toBeInTheDocument();
  });

  it('renders map toggle button', () => {
    render(<LeadFinder {...defaultProps} />);
    expect(screen.getByText('Hide Map')).toBeInTheDocument();
  });

  it('renders in French', () => {
    render(<LeadFinder {...defaultProps} lang="fr" t={(key, params) => t('fr', key, params)} />);
    expect(screen.getByText('Trouver des prospects')).toBeInTheDocument();
    expect(screen.getByText('Rechercher')).toBeInTheDocument();
  });

  it('renders in Arabic', () => {
    render(<LeadFinder {...defaultProps} lang="ar" t={(key, params) => t('ar', key, params)} />);
    expect(screen.getByText('البحث عن عملاء جدد')).toBeInTheDocument();
  });
});
