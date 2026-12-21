
import React, { useRef, useState, useMemo } from 'react';
import { Contact, Language, ContactStatus } from '../types';
import { translations } from '../translations';
import { Trash2, User, Phone, MapPin, Tag, Download, Upload, Plus, X, ChevronDown, Circle, Filter } from 'lucide-react';

interface ContactManagerProps {
  contacts: Contact[];
  onDelete: (id: string) => void;
  onUpdate: (id: string, updates: Partial<Contact>) => void;
  onImport?: (contacts: Contact[]) => void;
  lang: Language;
  t: (key: keyof typeof translations['en'], params?: any) => string;
}

const STATUS_OPTIONS: ContactStatus[] = ['new', 'contacted', 'interested', 'converted', 'do_not_contact'];

/**
 * Le CSV vient de l'extérieur : on n'accepte qu'un statut connu, sinon 'new'.
 * Sans ce filtre, une valeur libre remonterait jusqu'à `t('c_<valeur>')` qui
 * afficherait la clé brute sur la fiche contact.
 */
const parseStatus = (raw?: string): ContactStatus => {
  const value = (raw || '').trim().toLowerCase().replace(/\s+/g, '_');
  return STATUS_OPTIONS.includes(value as ContactStatus) ? (value as ContactStatus) : 'new';
};

const ContactManager: React.FC<ContactManagerProps> = ({ contacts, onDelete, onUpdate, onImport, lang, t }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newContact, setNewContact] = useState<{name: string, phone: string, category: string, address: string, status: ContactStatus}>({ 
      name: '', phone: '', category: '', address: '', status: 'new' 
  });
  
  // Filter state
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(new Set());

  const uniqueCategories = useMemo(() => {
     const cats = new Set<string>();
     contacts.forEach(c => {
         if (c.category && c.category.trim()) cats.add(c.category.trim());
         else cats.add('Uncategorized');
     });
     return Array.from(cats).sort();
  }, [contacts]);

  const toggleCategoryFilter = (cat: string) => {
      const next = new Set(selectedCategories);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      setSelectedCategories(next);
  };

  const filteredContacts = useMemo(() => {
      if (selectedCategories.size === 0) return contacts;
      return contacts.filter(c => {
          const cat = c.category && c.category.trim() ? c.category.trim() : 'Uncategorized';
          return selectedCategories.has(cat);
      });
  }, [contacts, selectedCategories]);

  const handleExport = () => {
    if (filteredContacts.length === 0) return;
    
    // Simple CSV generation
    const headers = ['Name', 'Phone', 'Category', 'Address', 'Status'];
    const rows = filteredContacts.map(c => [
      `"${c.name.replace(/"/g, '""')}"`,
      `"${c.phone.replace(/"/g, '""')}"`,
      `"${(c.category || '').replace(/"/g, '""')}"`,
      `"${(c.address || '').replace(/"/g, '""')}"`,
      `"${c.status || 'new'}"`
    ]);
    
    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `leadsup_contacts_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onImport) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (!text) return;

      const lines = text.split('\n');
      const newContacts: Contact[] = [];
      
      // Basic CSV parser (skips header if "Name" is in first row)
      let startIndex = 0;
      if (lines[0].toLowerCase().includes('name')) startIndex = 1;

      for (let i = startIndex; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        
        // Handle basic comma separation, removing quotes if present
        const parts = line.split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/).map(p => p.trim().replace(/^"|"$/g, ''));
        
        if (parts.length >= 1) {
           newContacts.push({
             id: crypto.randomUUID(),
             name: parts[0] || 'Unknown',
             phone: parts[1] || '',
             category: parts[2] || 'Imported',
             address: parts[3] || '',
             status: parseStatus(parts[4]),
             source: 'manual'
           });
        }
      }

      onImport(newContacts);
      if (fileInputRef.current) fileInputRef.current.value = '';
      alert(t('importedSuccess', { count: newContacts.length }));
    };
    reader.readAsText(file);
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContact.name || !onImport) return;

    const contact: Contact = {
      id: crypto.randomUUID(),
      name: newContact.name,
      phone: newContact.phone,
      category: newContact.category || 'Manual',
      address: newContact.address,
      source: 'manual',
      status: newContact.status
    };

    onImport([contact]);
    setNewContact({ name: '', phone: '', category: '', address: '', status: 'new' });
    setIsAddModalOpen(false);
  };

  const getStatusColor = (status: string = 'new') => {
      switch(status) {
          case 'new': return 'bg-blue-100 text-blue-700 border-blue-200';
          case 'contacted': return 'bg-orange-100 text-orange-700 border-orange-200';
          case 'interested': return 'bg-green-100 text-green-700 border-green-200';
          case 'converted': return 'bg-purple-100 text-purple-700 border-purple-200';
          case 'do_not_contact': return 'bg-red-100 text-red-700 border-red-200';
          default: return 'bg-slate-100 text-slate-700 border-slate-200';
      }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto animate-fade-in">
      <div className="mb-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 mb-2">{t('myContacts')}</h2>
          <p className="text-slate-500">{t('manageContacts')}</p>
        </div>
        <div className="flex gap-3 flex-wrap items-center">
            <input 
              type="file" 
              ref={fileInputRef} 
              onChange={handleFileChange} 
              accept=".csv" 
              className="hidden" 
            />
            
            {contacts.length > 0 && (
                <button 
                  onClick={() => setIsFilterOpen(!isFilterOpen)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg font-medium transition-colors ${isFilterOpen || selectedCategories.size > 0 ? 'bg-teal-100 text-teal-800 border border-teal-200' : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-50'}`}
                >
                   <Filter size={18} /> 
                   <span className="hidden sm:inline">{t('filters')}</span>
                   {selectedCategories.size > 0 && (
                       <span className="w-5 h-5 bg-teal-600 text-white text-xs rounded-full flex items-center justify-center">
                         {selectedCategories.size}
                       </span>
                   )}
                </button>
            )}

            <button 
              onClick={() => setIsAddModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 font-medium transition-colors"
            >
              <Plus size={18} /> <span className="hidden sm:inline">{t('addContact')}</span>
            </button>

            <button 
              onClick={handleImportClick}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 font-medium transition-colors"
            >
              <Upload size={18} /> <span className="hidden sm:inline">{t('importCsv')}</span>
            </button>
            <button 
              onClick={handleExport}
              disabled={filteredContacts.length === 0}
              className="flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 font-medium transition-colors"
            >
              <Download size={18} /> <span className="hidden sm:inline">{t('exportCsv')}</span>
            </button>
        </div>
      </div>
      
      {/* Filters Panel */}
      {isFilterOpen && (
        <div className="mb-6 bg-white p-5 rounded-xl border border-slate-200 shadow-sm animate-fade-in">
           <div className="flex justify-between items-center mb-3">
               <h3 className="font-bold text-slate-700 flex items-center gap-2">
                 <Filter size={16} /> {t('filterByCategory')}
               </h3>
               {selectedCategories.size > 0 && (
                  <button onClick={() => setSelectedCategories(new Set())} className="text-xs text-red-500 hover:text-red-600 font-medium hover:underline">
                     {t('clearFilters')}
                  </button>
               )}
           </div>
           <div className="flex flex-wrap gap-2">
              {uniqueCategories.map(cat => (
                 <button
                    key={cat}
                    onClick={() => toggleCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                       selectedCategories.has(cat) 
                         ? 'bg-teal-500 text-white border-teal-500 shadow-md shadow-teal-200' 
                         : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                 >
                    {cat === 'Uncategorized' ? t('uncategorized') : cat}
                 </button>
              ))}
              {uniqueCategories.length === 0 && (
                  <span className="text-slate-400 text-sm italic">{t('noCategoriesFound')}</span>
              )}
           </div>
        </div>
      )}

      {filteredContacts.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-3xl border border-dashed border-slate-300">
           <User size={48} className="mx-auto text-slate-300 mb-4" />
           <h3 className="text-lg font-semibold text-slate-700">{contacts.length > 0 ? t('foundResults', { count: 0 }) : t('noContacts')}</h3>
           <p className="text-slate-500 mb-6">{contacts.length > 0 ? t('clearFiltersHint') : t('noContactsDesc')}</p>
           {contacts.length === 0 && (
             <div className="flex justify-center gap-4">
                <button onClick={() => setIsAddModalOpen(true)} className="text-teal-600 font-medium hover:underline">
                  {t('addContact')}
                </button>
                <button onClick={handleImportClick} className="text-teal-600 font-medium hover:underline">
                  {t('uploadCsv')}
                </button>
             </div>
           )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredContacts.map((contact) => (
            <div key={contact.id} className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition-all group relative">
              <button 
                onClick={() => onDelete(contact.id)}
                className="absolute top-4 end-4 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all z-10"
              >
                <Trash2 size={18} />
              </button>

              <div className="flex items-start gap-4 mb-4">
                <div className="w-12 h-12 rounded-full bg-teal-100 text-teal-600 flex items-center justify-center font-bold text-xl shrink-0">
                  {contact.name.charAt(0).toUpperCase()}
                </div>
                <div>
                   <h3 className="font-bold text-slate-800 leading-tight mb-1 line-clamp-1" title={contact.name}>{contact.name}</h3>
                   <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-600">
                      <Tag size={10} /> {contact.category || 'Lead'}
                   </span>
                </div>
              </div>

              <div className="space-y-2 text-sm text-slate-600 mb-4">
                <div className="flex items-center gap-3">
                  <Phone size={14} className="text-slate-400 rtl:rotate-180-if-needed" />
                  <span className="font-mono bg-slate-50 px-1 rounded select-all" dir="ltr">{contact.phone || 'N/A'}</span>
                </div>
                <div className="flex items-center gap-3">
                  <MapPin size={14} className="text-slate-400 shrink-0" />
                  <span className="truncate" title={contact.address}>{contact.address || t('noAddress')}</span>
                </div>
              </div>

              <div className="relative pt-3 border-t border-slate-100">
                 <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border ${getStatusColor(contact.status)}`}>
                     <Circle size={8} fill="currentColor" />
                     {t(`c_${contact.status || 'new'}` as any)}
                     <ChevronDown size={12} className="opacity-50" />
                 </div>
                 {/* Invisible select to handle state change comfortably */}
                 <select 
                    value={contact.status || 'new'}
                    onChange={(e) => onUpdate(contact.id, { status: e.target.value as ContactStatus })}
                    className="absolute inset-x-0 bottom-0 top-3 opacity-0 cursor-pointer w-full"
                 >
                    {STATUS_OPTIONS.map(s => (
                        <option key={s} value={s}>{t(`c_${s}` as any)}</option>
                    ))}
                 </select>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Contact Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
             <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
               <h3 className="text-lg font-bold text-slate-800">{t('addContact')}</h3>
               <button onClick={() => setIsAddModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                 <X size={20} />
               </button>
             </div>
             
             <form onSubmit={handleAddSubmit} className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">{t('nameLabel')} *</label>
                  <input 
                    type="text" 
                    required
                    value={newContact.name}
                    onChange={(e) => setNewContact({...newContact, name: e.target.value})}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none"
                    placeholder="ex: John Doe"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">{t('phoneLabel')}</label>
                  <input 
                    type="text" 
                    value={newContact.phone}
                    onChange={(e) => setNewContact({...newContact, phone: e.target.value})}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none"
                    placeholder="ex: +123456789"
                    dir="ltr"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">{t('categoryLabel')}</label>
                      <input 
                        type="text" 
                        value={newContact.category}
                        onChange={(e) => setNewContact({...newContact, category: e.target.value})}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none"
                        placeholder="ex: VIP"
                      />
                    </div>
                     <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">{t('statusLabel')}</label>
                      <select 
                        value={newContact.status}
                        onChange={(e) => setNewContact({...newContact, status: e.target.value as ContactStatus})}
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none bg-white"
                      >
                         {STATUS_OPTIONS.map(s => (
                             <option key={s} value={s}>{t(`c_${s}` as any)}</option>
                         ))}
                      </select>
                    </div>
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">{t('addressLabel')}</label>
                    <input 
                      type="text" 
                      value={newContact.address}
                      onChange={(e) => setNewContact({...newContact, address: e.target.value})}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none"
                      placeholder="ex: New York"
                    />
                </div>

                <div className="pt-4 flex gap-3 justify-end">
                   <button 
                     type="button" 
                     onClick={() => setIsAddModalOpen(false)}
                     className="px-4 py-2 text-slate-600 font-medium hover:bg-slate-100 rounded-xl transition-colors"
                   >
                     {t('cancel')}
                   </button>
                   <button 
                     type="submit" 
                     className="px-6 py-2 bg-teal-600 text-white font-medium rounded-xl hover:bg-teal-700 transition-colors shadow-lg shadow-teal-900/10"
                   >
                     {t('save')}
                   </button>
                </div>
             </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ContactManager;
