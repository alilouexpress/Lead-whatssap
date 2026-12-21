
import React, { useState, useEffect, useRef } from 'react';
import { Contact, Language, Campaign, Attachment } from '../types';
import { translations } from '../translations';
import { Send, CheckCircle, Smartphone, X, Play, Sparkles, Loader2, PauseCircle, AlertCircle, Download, FileText, Paperclip, Image as ImageIcon, Trash2 } from 'lucide-react';
import { improveMessage } from '../services/geminiService';

interface CampaignRunnerProps {
  contacts: Contact[];
  onUpdateContact: (id: string, updates: Partial<Contact>) => void;
  lang: Language;
  t: (key: keyof typeof translations['en'], params?: any) => string;
}

/** Les pièces jointes vivent en Base64 dans le state : au-delà, le navigateur souffre. */
const MAX_ATTACHMENT_MB = 2;
const MAX_ATTACHMENT_BYTES = MAX_ATTACHMENT_MB * 1024 * 1024;

const CampaignRunner: React.FC<CampaignRunnerProps> = ({ contacts, onUpdateContact, lang, t }) => {
  const [step, setStep] = useState<'setup' | 'running'>('setup');
  const [status, setStatus] = useState<Campaign['status']>('draft');
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(new Set());
  const [messageText, setMessageText] = useState('');
  const [isImproving, setIsImproving] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Running state
  const [queue, setQueue] = useState<{ contact: Contact; status: 'pending' | 'sent' | 'skipped' }[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);

  // Initialize selection with all contacts
  useEffect(() => {
    setSelectedContactIds(new Set(contacts.map(c => c.id)));
  }, [contacts]);

  const toggleContact = (id: string) => {
    const next = new Set(selectedContactIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedContactIds(next);
  };

  const startCampaign = () => {
    if (selectedContactIds.size === 0 || !messageText.trim()) return;
    
    const newQueue = contacts
      .filter(c => selectedContactIds.has(c.id))
      .map(c => ({ contact: c, status: 'pending' as const }));
    
    setQueue(newQueue);
    setCurrentIndex(0);
    setStep('running');
    setStatus('sending');
  };

  const handleImprove = async (tone: 'professional' | 'friendly' | 'persuasive') => {
    if (!messageText.trim()) return;
    setIsImproving(true);
    try {
        const rewritten = await improveMessage(messageText, tone);
        setMessageText(rewritten);
    } catch (e) {
        console.error(e);
    } finally {
        setIsImproving(false);
    }
  };

  // File Upload Handlers
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    if (file.size > MAX_ATTACHMENT_BYTES) {
      alert(t('fileTooLarge', { max: MAX_ATTACHMENT_MB }));
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      const result = ev.target?.result as string;
      const newAttachment: Attachment = {
        id: crypto.randomUUID(),
        name: file.name,
        type: file.type.startsWith('image/') ? 'image' : 'document',
        mimeType: file.type,
        data: result
      };
      setAttachments(prev => [...prev, newAttachment]);
    };
    reader.readAsDataURL(file);
    
    // Reset input
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeAttachment = (id: string) => {
    setAttachments(prev => prev.filter(a => a.id !== id));
  };

  const generateWhatsAppLink = (phone: string, name: string) => {
    let cleanPhone = phone.replace(/\D/g, ''); 
    const personalizedMessage = messageText.replace(/{name}/g, name);
    const encodedMessage = encodeURIComponent(personalizedMessage);
    return `https://wa.me/${cleanPhone}?text=${encodedMessage}`;
  };

  const checkCompletion = (updatedQueue: typeof queue, index: number) => {
    if (index >= updatedQueue.length - 1 && updatedQueue.every(i => i.status !== 'pending')) {
      setStatus('completed');
    }
  };

  /** Renvoie une nouvelle file avec le statut de l'élément `index` remplacé. */
  const queueWithStatusAt = (index: number, itemStatus: 'sent' | 'skipped') =>
    queue.map((item, i) => (i === index ? { ...item, status: itemStatus } : item));

  const markSentAndNext = () => {
    const updatedQueue = queueWithStatusAt(currentIndex, 'sent');

    // Auto-update status to 'contacted' in the main list
    onUpdateContact(updatedQueue[currentIndex].contact.id, { status: 'contacted' });

    setQueue(updatedQueue);

    checkCompletion(updatedQueue, currentIndex);
    if (currentIndex < queue.length - 1) {
      setCurrentIndex(prev => prev + 1);
    }
  };

  const skipAndNext = () => {
    const updatedQueue = queueWithStatusAt(currentIndex, 'skipped');
    setQueue(updatedQueue);

    checkCompletion(updatedQueue, currentIndex);
    if (currentIndex < queue.length - 1) {
      setCurrentIndex(prev => prev + 1);
    }
  };

  const resetCampaign = () => {
    setStep('setup');
    setStatus('draft');
  };
  
  const downloadReport = () => {
     // En-têtes volontairement en anglais : le CSV est relu par des outils, pas
     // par l'utilisateur, et doit rester stable quelle que soit la langue.
     const headers = ['Name', 'Phone', 'Result'];
     const rows = queue.map(item => [
         `"${item.contact.name.replace(/"/g, '""')}"`,
         `"${item.contact.phone}"`,
         `"${item.status}"`
     ]);
     
     const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
     const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
     const url = URL.createObjectURL(blob);
     
     const link = document.createElement('a');
     link.href = url;
     link.setAttribute('download', `campaign_report_${new Date().toISOString().slice(0,10)}.csv`);
     document.body.appendChild(link);
     link.click();
     document.body.removeChild(link);
  };

  const getStatusBadge = () => {
    let colorClass = 'bg-slate-100 text-slate-600 border-slate-200';
    let icon = <PauseCircle size={14} />;
    let labelKey = 'status_draft';

    switch (status) {
      case 'draft':
        colorClass = 'bg-slate-100 text-slate-600 border-slate-200';
        icon = <Sparkles size={14} />;
        labelKey = 'status_draft';
        break;
      case 'sending':
        colorClass = 'bg-blue-100 text-blue-600 border-blue-200';
        icon = <Loader2 size={14} className="animate-spin" />;
        labelKey = 'status_sending';
        break;
      case 'completed':
        colorClass = 'bg-green-100 text-green-600 border-green-200';
        icon = <CheckCircle size={14} />;
        labelKey = 'status_completed';
        break;
      case 'failed':
        colorClass = 'bg-red-100 text-red-600 border-red-200';
        icon = <AlertCircle size={14} />;
        labelKey = 'status_failed';
        break;
    }

    return (
      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider border ${colorClass}`}>
        {icon}
        {t(labelKey as any)}
      </span>
    );
  };

  if (step === 'setup') {
    return (
      <div className="max-w-4xl mx-auto p-6 animate-fade-in">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold text-slate-800">{t('createCampaign')}</h2>
          {getStatusBadge()}
        </div>
        
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="space-y-6">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
              <label className="block font-semibold text-slate-700 mb-2">{t('messageTemplate')}</label>
              <p className="text-xs text-slate-500 mb-3">{t('templateDesc', { name: '{name}' })}</p>
              <textarea
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="w-full h-40 p-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 outline-none resize-none transition-all mb-4"
                placeholder="Hello {name}, I noticed your business and wanted to reach out..."
              />
              
              {/* Attachments Section */}
              <div className="mb-4">
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  onChange={handleFileChange} 
                  className="hidden" 
                  accept="image/*,application/pdf"
                />
                <div className="flex items-center justify-between mb-2">
                   <label className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                      <Paperclip size={16} /> {t('attachments')}
                   </label>
                   <button 
                     onClick={() => fileInputRef.current?.click()}
                     className="text-xs text-teal-600 font-medium hover:underline"
                   >
                     {t('addAttachment')}
                   </button>
                </div>
                
                {attachments.length === 0 ? (
                  <div 
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-200 rounded-xl p-4 text-center cursor-pointer hover:bg-slate-50 transition-colors"
                  >
                     <p className="text-xs text-slate-400">{t('dropFiles')}</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                     {attachments.map(att => (
                       <div key={att.id} className="flex items-center gap-3 p-2 bg-slate-50 rounded-lg border border-slate-100">
                          <div className="w-10 h-10 bg-white rounded-md flex items-center justify-center border border-slate-200 shrink-0">
                             {att.type === 'image' ? (
                               <img src={att.data} alt="preview" className="w-full h-full object-cover rounded-md" />
                             ) : (
                               <FileText size={20} className="text-slate-400" />
                             )}
                          </div>
                          <div className="flex-1 min-w-0">
                             <p className="text-sm font-medium text-slate-700 truncate">{att.name}</p>
                             <p className="text-xs text-slate-400 uppercase">{att.type}</p>
                          </div>
                          <button onClick={() => removeAttachment(att.id)} className="p-1.5 text-slate-400 hover:text-red-500 transition-colors">
                             <Trash2 size={16} />
                          </button>
                       </div>
                     ))}
                  </div>
                )}
              </div>

              {/* AI Rewrite Tools */}
              <div className="pt-4 border-t border-slate-100">
                <div className="flex items-center gap-2 mb-3 text-teal-600 font-medium text-sm">
                   {isImproving ? <Loader2 className="animate-spin" size={16} /> : <Sparkles size={16} />}
                   <span>{isImproving ? t('rewriting') : t('aiRewrite')}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                   <button 
                     onClick={() => handleImprove('professional')}
                     disabled={isImproving || !messageText}
                     className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-200 disabled:opacity-50 transition-colors"
                   >
                     {t('professional')}
                   </button>
                   <button 
                     onClick={() => handleImprove('friendly')}
                     disabled={isImproving || !messageText}
                     className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-200 disabled:opacity-50 transition-colors"
                   >
                     {t('friendly')}
                   </button>
                   <button 
                     onClick={() => handleImprove('persuasive')}
                     disabled={isImproving || !messageText}
                     className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-teal-50 hover:text-teal-700 hover:border-teal-200 disabled:opacity-50 transition-colors"
                   >
                     {t('persuasive')}
                   </button>
                </div>
              </div>
            </div>

            <div className="bg-teal-50 p-4 rounded-xl border border-teal-100">
              <h4 className="text-teal-800 font-semibold mb-1 flex items-center gap-2">
                <Smartphone size={16} /> {t('howItWorks')}
              </h4>
              <p className="text-sm text-teal-700 leading-relaxed">
                {t('howItWorksDesc')}
              </p>
            </div>
          </div>

          <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 h-[500px] flex flex-col">
            <div className="flex justify-between items-center mb-4">
              <label className="font-semibold text-slate-700">{t('recipients')} ({selectedContactIds.size})</label>
              <button 
                onClick={() => setSelectedContactIds(selectedContactIds.size === contacts.length ? new Set() : new Set(contacts.map(c => c.id)))}
                className="text-sm text-teal-600 hover:text-teal-700 font-medium"
              >
                {selectedContactIds.size === contacts.length ? t('deselectAll') : t('selectAll')}
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto space-y-2 pe-2">
              {contacts.length === 0 ? (
                <div className="text-center text-slate-400 py-10">
                   <p className="mb-2">{t('noContacts')}</p>
                </div>
              ) : contacts.map(contact => (
                <div 
                  key={contact.id} 
                  onClick={() => toggleContact(contact.id)}
                  className={`p-3 rounded-lg border flex items-center justify-between cursor-pointer transition-colors ${
                    selectedContactIds.has(contact.id) 
                      ? 'bg-teal-50 border-teal-200' 
                      : 'bg-white border-slate-100 hover:bg-slate-50'
                  }`}
                >
                  <div className="overflow-hidden">
                    <p className="font-medium text-slate-800 truncate">{contact.name}</p>
                    <p className="text-xs text-slate-500 font-mono truncate">
                       <span dir="ltr">{contact.phone || t('noPhone')}</span>
                    </p>
                  </div>
                  <div className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                    selectedContactIds.has(contact.id) ? 'bg-teal-500 border-teal-500' : 'border-slate-300'
                  }`}>
                    {selectedContactIds.has(contact.id) && <CheckCircle size={12} className="text-white" />}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-8 flex justify-end">
          <button
            onClick={startCampaign}
            disabled={selectedContactIds.size === 0 || !messageText.trim()}
            className="bg-teal-600 hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed text-white px-8 py-3 rounded-xl font-bold text-lg flex items-center gap-2 shadow-lg shadow-teal-900/10 transition-all rtl:flex-row-reverse"
          >
            <Play size={20} fill="currentColor" className="rtl:rotate-180" />
            {t('startQueue')}
          </button>
        </div>
      </div>
    );
  }

  // Running State - Focus Mode
  const currentItem = queue[currentIndex];
  const isFinished = queue.every(i => i.status !== 'pending');
  const sentCount = queue.filter(i => i.status === 'sent').length;
  const skippedCount = queue.filter(i => i.status === 'skipped').length;

  return (
    <div className="max-w-2xl mx-auto p-6 animate-fade-in h-full flex flex-col">
       <div className="flex items-center justify-between mb-6">
        <div>
           <div className="flex items-center gap-3">
             <h2 className="text-2xl font-bold text-slate-800">{t('campaignMode')}</h2>
             {getStatusBadge()}
           </div>
           <p className="text-slate-500 text-sm mt-1">{t('howItWorks')}</p>
        </div>
        <button onClick={resetCampaign} className="text-slate-600 hover:text-slate-800 text-sm font-medium">
          {t('exitCampaign')}
        </button>
       </div>

       {isFinished ? (
          <div className="bg-white rounded-3xl p-8 shadow-sm border border-slate-200 mt-4 text-center">
              <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <CheckCircle size={32} />
              </div>
              <h3 className="text-2xl font-bold text-slate-800 mb-2">{t('campaignCompleted')}</h3>
              <p className="text-slate-500 mb-6">{t('campaignCompletedDesc')}</p>
              
              <div className="flex justify-center gap-8 mb-6 pb-6 border-b border-slate-100">
                 <div className="text-center">
                    <p className="text-3xl font-bold text-teal-600">{sentCount}</p>
                    <p className="text-xs text-slate-400 uppercase">{t('sent')}</p>
                 </div>
                 <div className="text-center">
                    <p className="text-3xl font-bold text-slate-400">{skippedCount}</p>
                    <p className="text-xs text-slate-400 uppercase">{t('skipped')}</p>
                 </div>
              </div>

              {/* Detailed Report Table */}
              <div className="text-start mb-6">
                  <div className="flex items-center justify-between mb-2 px-1">
                      <h4 className="font-bold text-slate-700 flex items-center gap-2">
                          <FileText size={16} /> {t('detailedReport')}
                      </h4>
                      <button onClick={downloadReport} className="text-teal-600 text-sm font-medium flex items-center gap-1 hover:underline">
                          <Download size={14} /> {t('downloadReport')}
                      </button>
                  </div>
                  <div className="bg-slate-50 rounded-xl border border-slate-200 max-h-60 overflow-y-auto">
                      <table className="w-full text-sm text-left">
                          <thead className="bg-slate-100 text-slate-500 sticky top-0">
                              <tr>
                                  <th className="px-4 py-2 font-medium">{t('nameLabel')}</th>
                                  <th className="px-4 py-2 font-medium">{t('phoneLabel')}</th>
                                  <th className="px-4 py-2 font-medium text-end">{t('status')}</th>
                              </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                              {queue.map((item, idx) => (
                                  <tr key={idx} className="hover:bg-white">
                                      <td className="px-4 py-2 font-medium text-slate-700">{item.contact.name}</td>
                                      <td className="px-4 py-2 font-mono text-slate-500" dir="ltr">{item.contact.phone}</td>
                                      <td className="px-4 py-2 text-end">
                                          {item.status === 'sent' ? (
                                              <span className="inline-flex items-center gap-1 text-green-600 font-bold text-xs bg-green-50 px-2 py-0.5 rounded-full">
                                                  <CheckCircle size={10} /> {t('sent')}
                                              </span>
                                          ) : (
                                              <span className="inline-flex items-center gap-1 text-slate-400 font-bold text-xs bg-slate-100 px-2 py-0.5 rounded-full">
                                                  <X size={10} /> {t('skipped')}
                                              </span>
                                          )}
                                      </td>
                                  </tr>
                              ))}
                          </tbody>
                      </table>
                  </div>
              </div>

              <button 
                onClick={resetCampaign}
                className="bg-slate-900 text-white px-6 py-3 rounded-xl font-medium w-full"
              >
                {t('startNew')}
              </button>
          </div>
       ) : (
         <div className="flex-1 flex flex-col gap-6">
            {/* Progress Bar */}
            <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden" dir="ltr">
               <div 
                  className="bg-teal-500 h-full transition-all duration-300" 
                  style={{ width: `${((currentIndex) / queue.length) * 100}%` }} 
               />
            </div>
            <div className="text-center text-sm text-slate-500 font-medium">
               {t('contactOf', { current: currentIndex + 1, total: queue.length })}
            </div>

            {/* Current Card */}
            <div className="bg-white border border-slate-200 shadow-xl rounded-3xl p-8 flex flex-col items-center text-center relative overflow-hidden">
                <div className="absolute top-0 start-0 w-full h-2 bg-gradient-to-r from-teal-400 to-blue-500" />
                
                <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center text-2xl font-bold text-slate-600 mb-4">
                  {currentItem.contact.name.charAt(0).toUpperCase()}
                </div>
                
                <h3 className="text-2xl font-bold text-slate-800 mb-1">{currentItem.contact.name}</h3>
                <p className="text-slate-500 font-mono bg-slate-50 px-3 py-1 rounded-lg mb-6">
                   <span dir="ltr">{currentItem.contact.phone || t('noPhone')}</span>
                </p>

                <div className="w-full bg-slate-50 p-4 rounded-xl text-start mb-4 border border-slate-100 max-h-40 overflow-y-auto">
                   <p className="text-xs text-slate-400 mb-1 uppercase font-bold tracking-wider">{t('preview')}</p>
                   <p className="text-slate-700 whitespace-pre-wrap text-sm">
                      {messageText.replace(/{name}/g, currentItem.contact.name)}
                   </p>
                </div>
                
                {/* Attachments Reminder */}
                {attachments.length > 0 && (
                   <div className="w-full bg-yellow-50 border border-yellow-100 rounded-xl p-3 mb-6 flex flex-col gap-2">
                      <div className="flex items-start gap-2 text-yellow-800 text-xs font-medium text-start">
                         <AlertCircle size={14} className="mt-0.5 shrink-0" />
                         <p>{t('manualAttachNotice')}</p>
                      </div>
                      <div className="flex gap-2 overflow-x-auto pb-1">
                          {attachments.map(att => (
                             <div key={att.id} className="w-16 h-16 bg-white border border-yellow-200 rounded-lg flex items-center justify-center shrink-0 overflow-hidden relative group cursor-grab">
                                {att.type === 'image' ? (
                                    <img src={att.data} alt="att" className="w-full h-full object-cover" />
                                ) : (
                                    <FileText size={24} className="text-yellow-600" />
                                )}
                             </div>
                          ))}
                      </div>
                   </div>
                )}

                <div className="flex gap-4 w-full">
                  <button 
                    onClick={skipAndNext}
                    className="flex-1 py-4 border border-slate-200 text-slate-600 font-bold rounded-xl hover:bg-slate-50 transition-colors"
                  >
                    {t('skip')}
                  </button>
                  
                  {currentItem.contact.phone ? (
                    <a 
                      href={generateWhatsAppLink(currentItem.contact.phone, currentItem.contact.name)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={markSentAndNext}
                      className="flex-[2] py-4 bg-green-500 hover:bg-green-600 text-white font-bold rounded-xl shadow-lg shadow-green-200 flex items-center justify-center gap-2 transition-all active:scale-95 rtl:flex-row-reverse"
                    >
                      <Send size={20} className="rtl:rotate-180"/> {t('sendNext')}
                    </a>
                  ) : (
                    <button disabled className="flex-[2] py-4 bg-slate-300 text-white font-bold rounded-xl cursor-not-allowed">
                       {t('invalidPhone')}
                    </button>
                  )}
                </div>
            </div>
            
            <div className="flex justify-between items-center px-4">
                 <button 
                   onClick={() => setCurrentIndex(Math.max(0, currentIndex - 1))}
                   disabled={currentIndex === 0}
                   className="text-slate-400 hover:text-slate-600 disabled:opacity-30"
                 >
                   {t('previous')}
                 </button>
                 <div className="flex gap-2 text-sm text-slate-400">
                    <span className="flex items-center gap-1"><CheckCircle size={14} /> {sentCount} {t('sent')}</span>
                    <span className="flex items-center gap-1"><X size={14} /> {skippedCount} {t('skipped')}</span>
                 </div>
            </div>
         </div>
       )}
    </div>
  );
};

export default CampaignRunner;
