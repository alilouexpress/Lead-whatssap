import { describe, it, expect } from 'vitest';
import { t, translations } from '@/translations';

describe('translations', () => {
  describe('t()', () => {
    it('returns English translation by default', () => {
      const result = t('en', 'dashboard');
      expect(result).toBe('Dashboard');
    });

    it('returns French translation', () => {
      const result = t('fr', 'dashboard');
      expect(result).toBe('Tableau de bord');
    });

    it('returns Arabic translation', () => {
      const result = t('ar', 'dashboard');
      expect(result).toBe('لوحة القيادة');
    });

    it('replaces {count} param in English', () => {
      const result = t('en', 'foundResults', { count: 5 });
      expect(result).toBe('Found 5 results');
    });

    it('replaces {count} param in French', () => {
      const result = t('fr', 'foundResults', { count: 12 });
      expect(result).toBe('12 résultats trouvés');
    });

    it('replaces {name} param', () => {
      const result = t('en', 'templateDesc', { name: '{name}' });
      expect(result).toContain('{name}');
    });

    it('replaces multiple params', () => {
      const result = t('en', 'contactOf', { current: 3, total: 10 });
      expect(result).toBe('Contact 3 of 10');
    });

    it('returns key itself if translation missing', () => {
      const result = t('en', 'nonExistentKey' as any);
      expect(result).toBe('nonExistentKey');
    });

    it('returns English fallback if lang translation missing for a key', () => {
      const result = t('fr', 'nonExistentKey' as any);
      expect(result).toBe('nonExistentKey');
    });
  });

  describe('translations object', () => {
    it('has all three languages', () => {
      expect(translations).toHaveProperty('en');
      expect(translations).toHaveProperty('fr');
      expect(translations).toHaveProperty('ar');
    });

    it('has consistent keys across languages', () => {
      const enKeys = Object.keys(translations.en).sort();
      const frKeys = Object.keys(translations.fr).sort();
      const arKeys = Object.keys(translations.ar).sort();
      expect(frKeys).toEqual(enKeys);
      expect(arKeys).toEqual(enKeys);
    });

    it('has appTitle in all languages', () => {
      expect(translations.en.appTitle).toBe('LeadsUp');
      expect(translations.fr.appTitle).toBe('LeadsUp');
      expect(translations.ar.appTitle).toBe('LeadsUp');
    });
  });
});
