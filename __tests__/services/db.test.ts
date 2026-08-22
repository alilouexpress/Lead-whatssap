import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { dbService } from '@/services/db';

describe('dbService', () => {
  describe('getConfig / setConfig', () => {
    it('returns default config when nothing is set', () => {
      localStorage.clear();
      const config = dbService.getConfig();
      expect(config.useServer).toBe(false);
      expect(config.serverUrl).toBe('http://localhost/leadsup/api.php');
    });

    it('persists server config', () => {
      localStorage.clear();
      dbService.setConfig(true, 'http://example.com/api');
      const config = dbService.getConfig();
      expect(config.useServer).toBe(true);
      expect(config.serverUrl).toBe('http://example.com/api');
    });

    it('removes trailing slash from server URL', () => {
      localStorage.clear();
      dbService.setConfig(true, 'http://example.com/api/');
      const config = dbService.getConfig();
      expect(config.serverUrl).toBe('http://example.com/api');
    });

    it('can toggle server mode off', () => {
      localStorage.clear();
      dbService.setConfig(true, 'http://example.com/api');
      dbService.setConfig(false, 'http://example.com/api');
      const config = dbService.getConfig();
      expect(config.useServer).toBe(false);
    });
  });

  describe('IndexedDB operations (local mode)', () => {
    it('getContacts returns an array', async () => {
      const contacts = await dbService.getContacts();
      expect(Array.isArray(contacts)).toBe(true);
    });

    it('saveContact and retrieve it', async () => {
      const id = `test-${Date.now()}-1`;
      const contact = { id, name: 'Alice Test', phone: '123', source: 'manual' as const };
      await dbService.saveContact(contact);
      const contacts = await dbService.getContacts();
      const found = contacts.find(c => c.id === id);
      expect(found).toBeDefined();
      expect(found!.name).toBe('Alice Test');
    });

    it('deleteContact removes it', async () => {
      const id = `test-${Date.now()}-2`;
      await dbService.saveContact({ id, name: 'Bob Delete', phone: '456', source: 'manual' as const });
      await dbService.deleteContact(id);
      const contacts = await dbService.getContacts();
      const found = contacts.find(c => c.id === id);
      expect(found).toBeUndefined();
    });

    it('saveContacts saves multiple', async () => {
      const ts = Date.now();
      const testContacts = [
        { id: `test-${ts}-a`, name: 'Bulk A', phone: '111', source: 'manual' as const },
        { id: `test-${ts}-b`, name: 'Bulk B', phone: '222', source: 'ai-search' as const },
      ];
      await dbService.saveContacts(testContacts);
      const contacts = await dbService.getContacts();
      expect(contacts.find(c => c.id === `test-${ts}-a`)).toBeDefined();
      expect(contacts.find(c => c.id === `test-${ts}-b`)).toBeDefined();
    });
  });
});
