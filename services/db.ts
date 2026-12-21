import { Contact, Campaign } from '../types';

const DB_NAME = 'LeadsUpDB';
const DB_VERSION = 1;
const STORE_CONTACTS = 'contacts';
const STORE_CAMPAIGNS = 'campaigns';

// --- CONFIGURATION HELPERS ---
const isServerMode = () => localStorage.getItem('leadsup_use_server') === 'true';
const getServerUrl = () => {
    const url = localStorage.getItem('leadsup_server_url') || 'http://localhost/leadsup/api.php';
    return url.replace(/\/$/, ''); // Remove trailing slash
};

// --- INDEXED DB IMPLEMENTATION (LOCAL) ---
const openDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = (event) => reject('Database error: ' + (event.target as any).error);
    request.onsuccess = (event) => resolve((event.target as IDBOpenDBRequest).result);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_CONTACTS)) {
        db.createObjectStore(STORE_CONTACTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CAMPAIGNS)) {
        db.createObjectStore(STORE_CAMPAIGNS, { keyPath: 'id' });
      }
    };
  });
};

const idbGet = async <T>(storeName: string): Promise<T[]> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readonly');
    const store = transaction.objectStore(storeName);
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

const idbPut = async <T>(storeName: string, item: T): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const request = store.put(item);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
};

const idbDelete = async (storeName: string, id: string): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
};

const idbBulkPut = async <T>(storeName: string, items: T[]): Promise<void> => {
    const db = await openDB();
    return new Promise<void>((resolve, reject) => {
       const transaction = db.transaction(storeName, 'readwrite');
       const store = transaction.objectStore(storeName);
       items.forEach(item => store.put(item));
       transaction.oncomplete = () => resolve();
       transaction.onerror = () => reject(transaction.error);
    });
};


// --- XAMPP API IMPLEMENTATION (REMOTE) ---
const api = {
    testConnection: async () => {
        try {
            const res = await fetch(`${getServerUrl()}?test=1`);
            const data = await res.json();
            return data.status === 'ok';
        } catch (e) {
            return false;
        }
    },
    getContacts: async (): Promise<Contact[]> => {
        const res = await fetch(getServerUrl());
        if (!res.ok) throw new Error('Server Error');
        return res.json();
    },
    saveContact: async (contact: Contact) => {
        // We use POST for single insert/upsert logic in our PHP
        const res = await fetch(getServerUrl(), {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify([contact])
        });
        if (!res.ok) throw new Error('Server Save Error');
    },
    updateContact: async (contact: Partial<Contact> & {id: string}) => {
         const res = await fetch(getServerUrl(), {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(contact)
        });
        if (!res.ok) throw new Error('Server Update Error');
    },
    saveContacts: async (contacts: Contact[]) => {
         const res = await fetch(getServerUrl(), {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(contacts)
        });
        if (!res.ok) throw new Error('Server Bulk Error');
    },
    deleteContact: async (id: string) => {
        // L'id part dans la query string lue par $_GET['id'] : sans encodage, un
        // id contenant & ou = viserait la mauvaise ligne (ou aucune).
        const res = await fetch(`${getServerUrl()}?id=${encodeURIComponent(id)}`, {
            method: 'DELETE'
        });
        if (!res.ok) throw new Error('Server Delete Error');
    }
};


// --- PUBLIC SERVICE ---
export const dbService = {
  // Config methods
  getConfig: () => ({
      useServer: isServerMode(),
      serverUrl: getServerUrl()
  }),
  setConfig: (useServer: boolean, url: string) => {
      localStorage.setItem('leadsup_use_server', String(useServer));
      localStorage.setItem('leadsup_server_url', url);
  },
  testConnection: api.testConnection,

  // Contact Methods
  getContacts: async () => {
      if (isServerMode()) {
          try {
              return await api.getContacts();
          } catch (e) {
              console.warn("Failed to fetch contacts from server, falling back to local IndexedDB:", e);
              return idbGet<Contact>(STORE_CONTACTS);
          }
      }
      return idbGet<Contact>(STORE_CONTACTS);
  },
  saveContact: async (contact: Contact) => {
      if (isServerMode()) {
          try {
              await api.saveContact(contact);
              // Keep local synced
              await idbPut(STORE_CONTACTS, contact);
              return;
          } catch (e) {
              console.warn("Failed to save contact to server, saving to local IndexedDB:", e);
              return idbPut(STORE_CONTACTS, contact);
          }
      }
      return idbPut(STORE_CONTACTS, contact);
  },
  // Specialized update for partial data
  updateContactData: async (id: string, updates: Partial<Contact>) => {
      const all = await idbGet<Contact>(STORE_CONTACTS);
      const existing = all.find(c => c.id === id);
      const updatedItem = existing ? { ...existing, ...updates } : null;

      if (isServerMode()) {
          try {
              await api.updateContact({ id, ...updates });
              if (updatedItem) {
                  await idbPut(STORE_CONTACTS, updatedItem);
              }
              return;
          } catch (e) {
              console.warn("Failed to update contact on server, updating local IndexedDB:", e);
              if (updatedItem) {
                  await idbPut(STORE_CONTACTS, updatedItem);
              }
              return;
          }
      } else {
           if (updatedItem) {
               await idbPut(STORE_CONTACTS, updatedItem);
           }
      }
  },
  deleteContact: async (id: string) => {
      if (isServerMode()) {
          try {
              await api.deleteContact(id);
              await idbDelete(STORE_CONTACTS, id);
              return;
          } catch (e) {
              console.warn("Failed to delete contact from server, deleting from local IndexedDB:", e);
              await idbDelete(STORE_CONTACTS, id);
              return;
          }
      }
      return idbDelete(STORE_CONTACTS, id);
  },
  saveContacts: async (contacts: Contact[]) => {
      if (isServerMode()) {
          try {
              await api.saveContacts(contacts);
              await idbBulkPut(STORE_CONTACTS, contacts);
              return;
          } catch (e) {
              console.warn("Failed to save contacts to server, saving to local IndexedDB:", e);
              await idbBulkPut(STORE_CONTACTS, contacts);
              return;
          }
      }
      return idbBulkPut(STORE_CONTACTS, contacts);
  },
  
  // Campaigns are still local only for now as requested complexity was primarily for contacts
  getCampaigns: () => idbGet<Campaign>(STORE_CAMPAIGNS),
  saveCampaign: (campaign: Campaign) => idbPut(STORE_CAMPAIGNS, campaign),
};
