
import React, { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';
import LeadFinder from './components/LeadFinder';
import ContactManager from './components/ContactManager';
import CampaignRunner from './components/CampaignRunner';
import WhatsAppCampaign from './components/WhatsAppCampaign';
import { ViewState, Contact, Language } from './types';
import { translations, t } from './translations';
import { AlertTriangle, Globe, Database, CheckCircle, XCircle } from 'lucide-react';
import { dbService } from './services/db';

const App: React.FC = () => {
  const [currentView, setCurrentView] = useState<ViewState>('dashboard');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [apiKeyMissing, setApiKeyMissing] = useState(false);
  const [lang, setLang] = useState<Language>('en');
  const [dbReady, setDbReady] = useState(false);

  // Settings State
  const dbConfig = dbService.getConfig();
  const [useServer, setUseServer] = useState(dbConfig.useServer);
  const [serverUrl, setServerUrl] = useState(dbConfig.serverUrl);
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'success' | 'error'>('idle');

  // Helper to translate with current lang
  const translate = (key: keyof typeof translations['en'], params?: any) => t(lang, key, params);

  const loadData = async () => {
      try {
        const savedContacts = await dbService.getContacts();
        setContacts(savedContacts);
      } catch (e) {
        console.error("Failed to load contacts from DB", e);
        // Fallback to local storage if DB fails (migration path)
        const saved = localStorage.getItem('leadsup_contacts');
        if (saved) {
             setContacts(JSON.parse(saved));
        }
      } finally {
        setDbReady(true);
      }
    };

  useEffect(() => {
    if (!process.env.API_KEY) {
      setApiKeyMissing(true);
    }
    loadData();
  }, []);

  const handleAddContacts = async (newContacts: Contact[]) => {
    // Optimistic UI update
    const updated = [...contacts, ...newContacts];
    setContacts(updated);
    
    // Async DB save
    try {
        await dbService.saveContacts(newContacts);
    } catch (e) {
        console.error("Failed to save contacts to DB", e);
    }
    
    if (currentView !== 'contacts') {
       setCurrentView('contacts');
    }
  };

  const handleDeleteContact = async (id: string) => {
    const updated = contacts.filter(c => c.id !== id);
    setContacts(updated);
    await dbService.deleteContact(id);
  };
  
  const handleUpdateContact = async (id: string, updates: Partial<Contact>) => {
    const contactToUpdate = contacts.find(c => c.id === id);
    if (!contactToUpdate) return;
    
    const updatedContact = { ...contactToUpdate, ...updates };
    const updatedList = contacts.map(c => c.id === id ? updatedContact : c);
    
    setContacts(updatedList);
    // Use specialized update method
    await dbService.updateContactData(id, updates);
  };

  const handleSaveSettings = () => {
      dbService.setConfig(useServer, serverUrl);
      // Reload data based on new source
      loadData();
      alert("Settings Saved!");
  };

  const testConnection = async () => {
      setConnectionStatus('idle');
      // Temporary config for test
      const originalConfig = dbService.getConfig();
      dbService.setConfig(true, serverUrl);
      
      const success = await dbService.testConnection();
      setConnectionStatus(success ? 'success' : 'error');
      
      // Revert if not saved
      if (!useServer) {
          dbService.setConfig(originalConfig.useServer, originalConfig.serverUrl);
      }
  };

  const isRtl = lang === 'ar';

  if (apiKeyMissing) {
     return (
       <div className="h-screen w-screen bg-red-50 flex flex-col items-center justify-center p-6 text-center" dir={isRtl ? 'rtl' : 'ltr'}>
         <AlertTriangle size={64} className="text-red-500 mb-6" />
         <h1 className="text-3xl font-bold text-red-900 mb-4">Configuration Error</h1>
         <p className="text-red-700 max-w-lg">
           The <code>API_KEY</code> environment variable is missing.
         </p>
       </div>
     )
  }

  return (
    <div className={`flex h-screen bg-slate-50 overflow-hidden ${isRtl ? 'flex-row-reverse' : 'flex-row'}`} dir={isRtl ? 'rtl' : 'ltr'}>
      <Sidebar 
        currentView={currentView} 
        onChangeView={setCurrentView} 
        lang={lang}
        t={translate}
      />
      
      <main className="flex-1 overflow-y-auto">
        {currentView === 'dashboard' && <Dashboard contacts={contacts} lang={lang} t={translate} onNavigate={setCurrentView} />}
        {currentView === 'finder' && <LeadFinder onAddContacts={handleAddContacts} lang={lang} t={translate} />}
        {currentView === 'contacts' && <ContactManager contacts={contacts} onDelete={handleDeleteContact} onUpdate={handleUpdateContact} onImport={handleAddContacts} lang={lang} t={translate} />}
        {currentView === 'campaigns' && <CampaignRunner contacts={contacts} onUpdateContact={handleUpdateContact} lang={lang} t={translate} />}
        {currentView === 'whatsapp' && <WhatsAppCampaign contacts={contacts} lang={lang} t={translate} />}
        
        {currentView === 'settings' && (
          <div className="p-10 max-w-2xl mx-auto animate-fade-in space-y-8">
            <h2 className="text-2xl font-bold text-slate-800 mb-6">{translate('settings')}</h2>
            
            {/* Language Settings */}
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
               <label className="block font-semibold text-slate-700 mb-4 flex items-center gap-2">
                 <Globe size={18} /> {translate('selectLanguage')}
               </label>
               <div className="flex gap-4">
                  {(['en', 'fr', 'ar'] as Language[]).map((l) => (
                    <button
                      key={l}
                      onClick={() => setLang(l)}
                      className={`px-6 py-3 rounded-xl font-medium border transition-all ${
                        lang === l 
                          ? 'bg-teal-50 border-teal-500 text-teal-700' 
                          : 'bg-white border-slate-200 text-slate-600 hover:border-teal-200'
                      }`}
                    >
                      {l === 'en' ? 'English' : l === 'fr' ? 'Français' : 'العربية'}
                    </button>
                  ))}
               </div>
            </div>

            {/* Backend Settings */}
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-2">
                   <Database size={18} /> {translate('backendSettings')}
                </label>
                <p className="text-sm text-slate-500 mb-4">{translate('backendDesc')}</p>
                
                <div className="space-y-4">
                    <label className="flex items-center gap-3 cursor-pointer">
                        <input 
                           type="checkbox" 
                           checked={useServer} 
                           onChange={(e) => setUseServer(e.target.checked)}
                           className="w-5 h-5 text-teal-600 rounded focus:ring-teal-500"
                        />
                        <span className="text-slate-700 font-medium">{translate('useXampp')}</span>
                    </label>

                    <div className={`transition-all ${useServer ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
                        <label className="block text-sm font-medium text-slate-600 mb-1">{translate('serverUrl')}</label>
                        <div className="flex gap-2">
                            <input 
                                type="text" 
                                value={serverUrl}
                                onChange={(e) => setServerUrl(e.target.value)}
                                className="flex-1 px-4 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none font-mono text-sm"
                                placeholder="http://localhost/leadsup/api.php"
                                dir="ltr"
                            />
                            <button 
                                onClick={testConnection}
                                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl transition-colors"
                            >
                                {translate('testConnection')}
                            </button>
                        </div>
                        {connectionStatus === 'success' && (
                            <p className="text-green-600 text-sm mt-2 flex items-center gap-1 font-medium"><CheckCircle size={14} /> {translate('connected')}</p>
                        )}
                        {connectionStatus === 'error' && (
                            <p className="text-red-500 text-sm mt-2 flex items-center gap-1 font-medium"><XCircle size={14} /> {translate('connectionFailed')}</p>
                        )}
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex justify-end">
                        <button 
                          onClick={handleSaveSettings}
                          className="px-6 py-2 bg-teal-600 text-white font-medium rounded-xl hover:bg-teal-700 transition-colors shadow-lg shadow-teal-900/10"
                        >
                          {translate('save')}
                        </button>
                    </div>
                </div>
            </div>

            <div className="mt-8 text-center text-slate-400 text-sm">
               <p>{translate('appVersion')}: 2.1.0 (XAMPP Ready)</p>
               <p>{useServer ? "Connected to XAMPP Server" : translate('dataLocally')}</p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default App;
