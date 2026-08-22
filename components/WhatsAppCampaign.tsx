import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Smartphone, QrCode, CheckCircle, XCircle, RefreshCw, LogOut,
  Send, Users, MessageSquare, Paperclip, X, Play, Pause,
  ChevronRight, ChevronLeft, Image as ImageIcon, Film, FileText,
  Music, AlertCircle, Loader2, Clock, Zap, User, Phone, SkipForward,
  Download, BarChart2, CheckCheck, Wifi, WifiOff
} from 'lucide-react';
import { Contact, Language } from '../types';
import { translations } from '../translations';

// ─── Types ────────────────────────────────────────────────────────────────────

type WaStatus = 'disconnected' | 'connecting' | 'connected';
type StepId = 'connect' | 'compose' | 'contacts' | 'send';

interface WaInfo {
  phone: string;
  name: string;
  picture: string | null;
  connectedAt: string;
}

interface SendResult {
  contactId: string;
  phone: string;
  name: string;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';
  error?: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const SERVER = 'http://localhost:3001';
const POLL_INTERVAL = 2500;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatPhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

function getFileIcon(type: string) {
  if (type.startsWith('image/')) return <ImageIcon size={16} className="text-blue-500" />;
  if (type.startsWith('video/')) return <Film size={16} className="text-purple-500" />;
  if (type.startsWith('audio/')) return <Music size={16} className="text-orange-500" />;
  return <FileText size={16} className="text-slate-500" />;
}

function sleep(ms: number) {
  return new Promise<void>(r => setTimeout(r, ms));
}

// ─── Sub-components ───────────────────────────────────────────────────────────

// Step indicator
const StepBar: React.FC<{ steps: { id: StepId; label: string }[]; current: StepId }> = ({ steps, current }) => {
  const currentIdx = steps.findIndex(s => s.id === current);
  return (
    <div className="flex items-center gap-0 mb-8">
      {steps.map((step, idx) => {
        const done = idx < currentIdx;
        const active = idx === currentIdx;
        return (
          <React.Fragment key={step.id}>
            <div className="flex items-center gap-2">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all
                ${done ? 'bg-teal-500 text-white' : active ? 'bg-teal-600 text-white shadow-lg shadow-teal-200' : 'bg-slate-100 text-slate-400'}`}>
                {done ? <CheckCircle size={16} /> : idx + 1}
              </div>
              <span className={`text-sm font-medium hidden sm:block ${active ? 'text-teal-700' : done ? 'text-teal-500' : 'text-slate-400'}`}>
                {step.label}
              </span>
            </div>
            {idx < steps.length - 1 && (
              <div className={`flex-1 h-0.5 mx-2 min-w-[24px] ${done ? 'bg-teal-400' : 'bg-slate-200'}`} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────

interface WhatsAppCampaignProps {
  contacts: Contact[];
  lang: Language;
  t: (key: keyof typeof translations['en'], params?: any) => string;
}

const WhatsAppCampaign: React.FC<WhatsAppCampaignProps> = ({ contacts, lang }) => {
  const isRtl = lang === 'ar';

  // ── WhatsApp connection state ──
  const [waStatus, setWaStatus] = useState<WaStatus>('disconnected');
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [waInfo, setWaInfo] = useState<WaInfo | null>(null);
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);

  // ── Wizard step ──
  const [step, setStep] = useState<StepId>('connect');

  // ── Message ──
  const [messageText, setMessageText] = useState('');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Contact selection ──
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');

  // ── Delay config ──
  const [minDelay, setMinDelay] = useState(5);
  const [maxDelay, setMaxDelay] = useState(12);

  // ── Sending state ──
  const [sending, setSending] = useState(false);
  const [paused, setPaused] = useState(false);
  const [results, setResults] = useState<SendResult[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const pausedRef = useRef(false);
  const stopRef = useRef(false);

  const steps: { id: StepId; label: string }[] = [
    { id: 'connect', label: lang === 'ar' ? 'الاتصال' : lang === 'fr' ? 'Connexion' : 'Connect' },
    { id: 'compose', label: lang === 'ar' ? 'الرسالة' : lang === 'fr' ? 'Message' : 'Message' },
    { id: 'contacts', label: lang === 'ar' ? 'جهات الاتصال' : lang === 'fr' ? 'Contacts' : 'Contacts' },
    { id: 'send', label: lang === 'ar' ? 'الإرسال' : lang === 'fr' ? 'Envoi' : 'Send' },
  ];

  // ── Poll server status ────────────────────────────────────────────────────
  const pollStatus = useCallback(async () => {
    try {
      const res = await fetch(`${SERVER}/status`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) throw new Error('Server error');
      const data = await res.json();
      setServerOnline(true);
      setWaStatus(data.state);
      setQrCode(data.qr || null);
      if (data.info) setWaInfo(data.info);
      else if (data.state !== 'connected') setWaInfo(null);
    } catch {
      setServerOnline(false);
      setWaStatus('disconnected');
    }
  }, []);

  useEffect(() => {
    pollStatus();
    const interval = setInterval(pollStatus, POLL_INTERVAL);
    return () => clearInterval(interval);
  }, [pollStatus]);

  // ── When connected, auto-advance from connect step ──
  useEffect(() => {
    if (waStatus === 'connected' && step === 'connect') {
      // Don't auto-advance, let user click
    }
  }, [waStatus, step]);

  // ── Disconnect ────────────────────────────────────────────────────────────
  const handleDisconnect = async () => {
    if (!confirm(lang === 'fr' ? 'Déconnecter WhatsApp ?' : lang === 'ar' ? 'قطع الاتصال بواتساب؟' : 'Disconnect WhatsApp?')) return;
    try {
      await fetch(`${SERVER}/logout`, { method: 'POST' });
      setWaInfo(null);
      setStep('connect');
    } catch {}
  };

  // ── Reconnect ─────────────────────────────────────────────────────────────
  const handleReconnect = async () => {
    try {
      await fetch(`${SERVER}/reconnect`, { method: 'POST' });
    } catch {}
  };

  // ── File picker ────────────────────────────────────────────────────────────
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      alert(lang === 'fr' ? 'Fichier trop grand (max 50MB)' : 'File too large (max 50MB)');
      return;
    }
    setMediaFile(file);
    if (file.type.startsWith('image/') || file.type.startsWith('video/')) {
      setMediaPreview(URL.createObjectURL(file));
    } else {
      setMediaPreview(null);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeMedia = () => {
    setMediaFile(null);
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setMediaPreview(null);
  };

  // ── Contact selection ──────────────────────────────────────────────────────
  const filteredContacts = contacts.filter(c => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return c.name.toLowerCase().includes(q) || c.phone.includes(q) || (c.category || '').toLowerCase().includes(q);
  });

  const toggleContact = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(filteredContacts.map(c => c.id)));
  const deselectAll = () => setSelectedIds(new Set());

  // ── Send campaign ──────────────────────────────────────────────────────────
  const startSending = async () => {
    const queue = contacts.filter(c => selectedIds.has(c.id));
    if (queue.length === 0) return;

    const initialResults: SendResult[] = queue.map(c => ({
      contactId: c.id,
      phone: c.phone,
      name: c.name,
      status: 'pending',
    }));

    setResults(initialResults);
    setCurrentIdx(0);
    setSending(true);
    setPaused(false);
    pausedRef.current = false;
    stopRef.current = false;
    setStep('send');

    for (let i = 0; i < queue.length; i++) {
      if (stopRef.current) break;

      // Wait while paused
      while (pausedRef.current) {
        await sleep(500);
        if (stopRef.current) break;
      }
      if (stopRef.current) break;

      setCurrentIdx(i);
      const contact = queue[i];

      // Mark as sending
      setResults(prev => {
        const next = [...prev];
        next[i] = { ...next[i], status: 'sending' };
        return next;
      });

      // Skip if no phone
      if (!contact.phone || !formatPhone(contact.phone)) {
        setResults(prev => {
          const next = [...prev];
          next[i] = { ...next[i], status: 'skipped', error: 'No phone number' };
          return next;
        });
        continue;
      }

      // Build form data
      const form = new FormData();
      form.append('phone', formatPhone(contact.phone));

      // Personalize message
      const personalizedMsg = messageText
        .replace(/{name}/gi, contact.name)
        .replace(/{{name}}/gi, contact.name)
        .replace(/{phone}/gi, contact.phone);

      form.append('message', personalizedMsg);
      if (mediaFile) {
        form.append('file', mediaFile);
        form.append('caption', personalizedMsg);
      }

      try {
        const res = await fetch(`${SERVER}/send`, { method: 'POST', body: form });
        const data = await res.json();

        setResults(prev => {
          const next = [...prev];
          next[i] = {
            ...next[i],
            status: data.ok ? 'sent' : 'failed',
            error: data.ok ? undefined : data.error,
          };
          return next;
        });
      } catch (err: any) {
        setResults(prev => {
          const next = [...prev];
          next[i] = { ...next[i], status: 'failed', error: 'Network error' };
          return next;
        });
      }

      // Delay between messages (not after last one)
      if (i < queue.length - 1 && !stopRef.current) {
        const delay = (minDelay + Math.random() * (maxDelay - minDelay)) * 1000;
        await sleep(delay);
      }
    }

    setSending(false);
  };

  const togglePause = () => {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  };

  const stopCampaign = () => {
    stopRef.current = true;
    pausedRef.current = false;
    setSending(false);
    setPaused(false);
  };

  const resetCampaign = () => {
    setResults([]);
    setCurrentIdx(0);
    setSending(false);
    setPaused(false);
    stopRef.current = false;
    pausedRef.current = false;
    setStep('compose');
  };

  // ── Stats ──────────────────────────────────────────────────────────────────
  const sentCount = results.filter(r => r.status === 'sent').length;
  const failedCount = results.filter(r => r.status === 'failed').length;
  const skippedCount = results.filter(r => r.status === 'skipped').length;
  const pendingCount = results.filter(r => r.status === 'pending').length;
  const progress = results.length > 0 ? ((sentCount + failedCount + skippedCount) / results.length) * 100 : 0;
  const isFinished = !sending && results.length > 0 && pendingCount === 0;

  // ─── Download report ───────────────────────────────────────────────────────
  const downloadReport = () => {
    const rows = results.map(r => `"${r.name}","${r.phone}","${r.status}","${r.error || ''}"`);
    const csv = ['Name,Phone,Status,Error', ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `campaign_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  const lb = lang === 'fr' ? 'fr' : lang === 'ar' ? 'ar' : 'en';

  const lbl = {
    title: { en: 'WhatsApp Campaign', fr: 'Campagne WhatsApp', ar: 'حملة واتساب' }[lb],
    sub: { en: 'Send bulk messages with text and media.', fr: 'Envoyez des messages groupés avec texte et médias.', ar: 'أرسل رسائل جماعية مع نصوص ووسائط.' }[lb],

    // Connect
    scanQr: { en: 'Scan QR Code', fr: 'Scanner le QR Code', ar: 'مسح رمز QR' }[lb],
    scanQrDesc: { en: 'Open WhatsApp → ⋮ → Linked Devices → Link a Device', fr: 'Ouvrez WhatsApp → ⋮ → Appareils liés → Lier un appareil', ar: 'افتح واتساب ← ⋮ ← الأجهزة المرتبطة ← ربط جهاز' }[lb],
    connectedAs: { en: 'Connected as', fr: 'Connecté en tant que', ar: 'متصل بحساب' }[lb],
    disconnect: { en: 'Disconnect', fr: 'Déconnecter', ar: 'قطع الاتصال' }[lb],
    reconnect: { en: 'Reconnect', fr: 'Reconnecter', ar: 'إعادة الاتصال' }[lb],
    next: { en: 'Next →', fr: 'Suivant →', ar: '← التالي' }[lb],
    serverOffline: { en: 'WhatsApp server offline — run: node whatsapp-server/server.js', fr: 'Serveur WhatsApp hors ligne — lancez: node whatsapp-server/server.js', ar: 'خادم واتساب غير متصل — شغّل: node whatsapp-server/server.js' }[lb],

    // Compose
    messageLabel: { en: 'Message', fr: 'Message', ar: 'الرسالة' }[lb],
    messagePlaceholder: { en: 'Hello {name}, we have a special offer for you…', fr: 'Bonjour {name}, nous avons une offre spéciale pour vous…', ar: 'مرحباً {name}، لدينا عرض خاص لك…' }[lb],
    mediaLabel: { en: 'Attach Image, Video or Document', fr: 'Joindre Image, Vidéo ou Document', ar: 'إرفاق صورة أو فيديو أو مستند' }[lb],
    tipVariables: { en: 'Use {name} to personalize each message.', fr: 'Utilisez {name} pour personnaliser chaque message.', ar: 'استخدم {name} لتخصيص كل رسالة.' }[lb],
    preview: { en: 'Preview', fr: 'Aperçu', ar: 'معاينة' }[lb],

    // Contacts
    selectContacts: { en: 'Select Recipients', fr: 'Choisir les destinataires', ar: 'اختر المستلمين' }[lb],
    searchContacts: { en: 'Search by name, phone, category…', fr: 'Chercher par nom, téléphone, catégorie…', ar: 'البحث بالاسم أو الهاتف أو الفئة…' }[lb],
    selectAll: { en: 'Select all', fr: 'Tout sélectionner', ar: 'تحديد الكل' }[lb],
    deselectAll: { en: 'Clear', fr: 'Effacer', ar: 'إلغاء التحديد' }[lb],
    noContacts: { en: 'No contacts match your search.', fr: 'Aucun contact trouvé.', ar: 'لا توجد جهات اتصال مطابقة.' }[lb],
    delayLabel: { en: 'Delay between messages', fr: 'Délai entre les messages', ar: 'التأخير بين الرسائل' }[lb],
    delayDesc: { en: 'Random delay prevents WhatsApp from blocking your number.', fr: 'Le délai aléatoire protège votre numéro WhatsApp.', ar: 'التأخير العشوائي يحمي رقمك من الحظر.' }[lb],
    startCampaign: { en: 'Launch Campaign', fr: 'Lancer la campagne', ar: 'إطلاق الحملة' }[lb],

    // Send
    total: { en: 'Total', fr: 'Total', ar: 'المجموع' }[lb],
    sent: { en: 'Sent', fr: 'Envoyés', ar: 'تم الإرسال' }[lb],
    failed: { en: 'Failed', fr: 'Échoués', ar: 'فشل' }[lb],
    skipped: { en: 'Skipped', fr: 'Ignorés', ar: 'تخطي' }[lb],
    pause: { en: 'Pause', fr: 'Pause', ar: 'إيقاف مؤقت' }[lb],
    resume: { en: 'Resume', fr: 'Reprendre', ar: 'استئناف' }[lb],
    stop: { en: 'Stop', fr: 'Arrêter', ar: 'إيقاف' }[lb],
    newCampaign: { en: 'New Campaign', fr: 'Nouvelle campagne', ar: 'حملة جديدة' }[lb],
    downloadReport: { en: 'Download Report', fr: 'Télécharger le rapport', ar: 'تنزيل التقرير' }[lb],
    done: { en: 'Campaign Complete!', fr: 'Campagne terminée !', ar: 'اكتملت الحملة!' }[lb],
    currentlySending: { en: 'Sending to:', fr: 'Envoi en cours vers :', ar: 'جاري الإرسال إلى:' }[lb],
    back: { en: '← Back', fr: '← Retour', ar: 'رجوع →' }[lb],
  };

  // ─── Step: Connect ─────────────────────────────────────────────────────────
  const renderConnect = () => (
    <div className="space-y-6">
      {/* Server offline banner */}
      {serverOnline === false && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3">
          <WifiOff size={20} className="text-red-500 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-red-700 text-sm">
              {lbl.serverOffline}
            </p>
          </div>
        </div>
      )}

      {waStatus === 'connected' && waInfo ? (
        // Connected card
        <div className="bg-gradient-to-br from-teal-500 to-emerald-600 rounded-3xl p-6 text-white shadow-lg shadow-teal-200">
          <div className="flex items-center gap-4 mb-4">
            {waInfo.picture ? (
              <img src={waInfo.picture} alt="avatar" className="w-16 h-16 rounded-full border-2 border-white/40 object-cover" />
            ) : (
              <div className="w-16 h-16 rounded-full bg-white/20 flex items-center justify-center">
                <User size={28} className="text-white" />
              </div>
            )}
            <div>
              <div className="flex items-center gap-2 mb-1">
                <div className="w-2 h-2 rounded-full bg-green-300 animate-pulse" />
                <span className="text-sm text-white/70">{lbl.connectedAs}</span>
              </div>
              <p className="text-xl font-bold">{waInfo.name}</p>
              <p className="text-sm text-white/80 font-mono">{waInfo.phone}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={handleDisconnect} className="flex-1 bg-white/20 hover:bg-white/30 text-white text-sm font-medium py-2 px-4 rounded-xl flex items-center justify-center gap-2 transition-colors">
              <LogOut size={14} /> {lbl.disconnect}
            </button>
            <button
              onClick={() => setStep('compose')}
              className="flex-[2] bg-white text-teal-700 text-sm font-bold py-2 px-4 rounded-xl flex items-center justify-center gap-2 hover:bg-teal-50 transition-colors"
            >
              {lbl.next} <ChevronRight size={14} />
            </button>
          </div>
        </div>
      ) : (
        // QR / Connecting card
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${waStatus === 'connecting' ? 'bg-amber-50' : 'bg-slate-50'}`}>
                <Smartphone size={20} className={waStatus === 'connecting' ? 'text-amber-500' : 'text-slate-400'} />
              </div>
              <div>
                <h3 className="font-bold text-slate-800">{lbl.scanQr}</h3>
                <p className="text-xs text-slate-500 mt-0.5">{lbl.scanQrDesc}</p>
              </div>
            </div>
          </div>
          <div className="flex flex-col items-center py-8 px-6">
            {qrCode ? (
              <>
                <div className="rounded-2xl overflow-hidden border-4 border-teal-500 shadow-lg shadow-teal-100 mb-4">
                  <img src={qrCode} alt="QR Code" className="w-56 h-56 block" />
                </div>
                <p className="text-sm text-slate-500 text-center">
                  {lang === 'fr' ? 'Le QR code expire dans 60 secondes' : lang === 'ar' ? 'رمز QR ينتهي خلال 60 ثانية' : 'QR code expires in 60 seconds'}
                </p>
              </>
            ) : waStatus === 'connecting' ? (
              <div className="flex flex-col items-center gap-4 py-8">
                <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center">
                  <Loader2 size={28} className="text-amber-500 animate-spin" />
                </div>
                <p className="text-slate-600 font-medium">
                  {lang === 'fr' ? 'Connexion en cours…' : lang === 'ar' ? 'جاري الاتصال…' : 'Connecting…'}
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-4 py-8">
                <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center">
                  <QrCode size={28} className="text-slate-400" />
                </div>
                <p className="text-slate-500 text-sm text-center">
                  {serverOnline === false
                    ? (lang === 'fr' ? 'Serveur hors ligne' : lang === 'ar' ? 'الخادم غير متاح' : 'Server offline')
                    : (lang === 'fr' ? 'Démarrage…' : lang === 'ar' ? 'يبدأ…' : 'Starting…')}
                </p>
                <button onClick={handleReconnect} className="text-teal-600 text-sm font-medium flex items-center gap-1 hover:underline">
                  <RefreshCw size={14} /> {lbl.reconnect}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  // ─── Step: Compose ─────────────────────────────────────────────────────────
  const renderCompose = () => (
    <div className="space-y-5">
      {/* Message text */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
        <label className="block text-sm font-semibold text-slate-700 mb-2">
          <MessageSquare size={14} className="inline mr-1.5" />{lbl.messageLabel}
        </label>
        <textarea
          value={messageText}
          onChange={e => setMessageText(e.target.value)}
          placeholder={lbl.messagePlaceholder}
          rows={5}
          className="w-full px-4 py-3 border border-slate-200 rounded-xl text-slate-800 placeholder-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-teal-400 text-sm"
          dir={isRtl ? 'rtl' : 'ltr'}
        />
        <p className="text-xs text-slate-400 mt-2 flex items-center gap-1">
          <Zap size={11} /> {lbl.tipVariables}
        </p>

        {/* Preview */}
        {messageText && (
          <div className="mt-3 bg-teal-50 rounded-xl p-3 border border-teal-100">
            <p className="text-xs font-bold text-teal-600 mb-1 uppercase tracking-wider">{lbl.preview}</p>
            <p className="text-sm text-slate-700 whitespace-pre-wrap">
              {messageText.replace(/{name}/gi, contacts[0]?.name || 'Ahmed').replace(/{{name}}/gi, contacts[0]?.name || 'Ahmed')}
            </p>
          </div>
        )}
      </div>

      {/* Media */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
        <label className="block text-sm font-semibold text-slate-700 mb-3">
          <Paperclip size={14} className="inline mr-1.5" />{lbl.mediaLabel}
        </label>

        {mediaFile ? (
          <div className="flex items-center gap-3 bg-slate-50 rounded-xl p-3 border border-slate-200">
            {mediaPreview && mediaFile.type.startsWith('image/') ? (
              <img src={mediaPreview} alt="preview" className="w-16 h-16 object-cover rounded-lg border" />
            ) : mediaPreview && mediaFile.type.startsWith('video/') ? (
              <video src={mediaPreview} className="w-16 h-16 object-cover rounded-lg border" />
            ) : (
              <div className="w-16 h-16 bg-white rounded-lg border flex items-center justify-center">
                {getFileIcon(mediaFile.type)}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-slate-700 truncate">{mediaFile.name}</p>
              <p className="text-xs text-slate-400">{(mediaFile.size / 1024 / 1024).toFixed(2)} MB</p>
            </div>
            <button onClick={removeMedia} className="text-slate-400 hover:text-red-500 p-1 transition-colors">
              <X size={18} />
            </button>
          </div>
        ) : (
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full border-2 border-dashed border-slate-200 rounded-xl py-6 text-slate-400 hover:border-teal-300 hover:text-teal-500 transition-colors flex flex-col items-center gap-2"
          >
            <Paperclip size={24} />
            <span className="text-sm">
              {lang === 'fr' ? 'Cliquez pour choisir un fichier (image, vidéo, PDF, audio…)' :
               lang === 'ar' ? 'انقر لاختيار ملف (صورة، فيديو، PDF، صوت…)' :
               'Click to choose a file (image, video, PDF, audio…)'}
            </span>
            <span className="text-xs">Max 50MB</span>
          </button>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      {/* Navigation */}
      <div className="flex gap-3">
        <button onClick={() => setStep('connect')} className="px-5 py-3 border border-slate-200 text-slate-600 rounded-xl font-medium text-sm hover:bg-slate-50 transition-colors">
          {lbl.back}
        </button>
        <button
          onClick={() => setStep('contacts')}
          disabled={!messageText.trim()}
          className="flex-1 py-3 bg-teal-600 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl font-bold text-sm hover:bg-teal-700 disabled:cursor-not-allowed transition-colors"
        >
          {lbl.next}
        </button>
      </div>
    </div>
  );

  // ─── Step: Contacts ────────────────────────────────────────────────────────
  const renderContacts = () => (
    <div className="space-y-5">
      {/* Search + select all */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm font-semibold text-slate-700">
            {lang === 'fr' ? `${selectedIds.size} contacts sélectionnés` :
             lang === 'ar' ? `${selectedIds.size} جهة اتصال محددة` :
             `${selectedIds.size} contacts selected`}
          </span>
          <div className="flex gap-2">
            <button onClick={selectAll} className="text-xs text-teal-600 hover:underline font-medium">{lbl.selectAll}</button>
            <span className="text-slate-300">|</span>
            <button onClick={deselectAll} className="text-xs text-slate-400 hover:underline">{lbl.deselectAll}</button>
          </div>
        </div>
        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder={lbl.searchContacts}
          className="w-full px-4 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
          dir={isRtl ? 'rtl' : 'ltr'}
        />
      </div>

      {/* Contact list */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {filteredContacts.length === 0 ? (
          <div className="p-8 text-center text-slate-400">
            <Users size={32} className="mx-auto mb-2 opacity-40" />
            <p className="text-sm">{lbl.noContacts}</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {filteredContacts.map(c => (
              <label key={c.id} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedIds.has(c.id)}
                  onChange={() => toggleContact(c.id)}
                  className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500"
                />
                <div className="w-8 h-8 rounded-full bg-teal-50 text-teal-700 flex items-center justify-center font-bold text-sm shrink-0">
                  {c.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-800 truncate">{c.name}</p>
                  <p className="text-xs text-slate-400 font-mono" dir="ltr">{c.phone || '—'}</p>
                </div>
                {c.category && (
                  <span className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full shrink-0">
                    {c.category}
                  </span>
                )}
              </label>
            ))}
          </div>
        )}
      </div>

      {/* Delay config */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
        <div className="flex items-start gap-2 mb-3">
          <Clock size={16} className="text-slate-500 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-slate-700">{lbl.delayLabel}</p>
            <p className="text-xs text-slate-400 mt-0.5">{lbl.delayDesc}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <label className="text-xs text-slate-500 mb-1 block">Min (s)</label>
            <input
              type="number"
              value={minDelay}
              min={2}
              max={60}
              onChange={e => setMinDelay(Number(e.target.value))}
              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
            />
          </div>
          <div className="text-slate-300 text-lg mt-4">—</div>
          <div className="flex-1">
            <label className="text-xs text-slate-500 mb-1 block">Max (s)</label>
            <input
              type="number"
              value={maxDelay}
              min={minDelay + 1}
              max={120}
              onChange={e => setMaxDelay(Number(e.target.value))}
              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
            />
          </div>
          <div className="flex-1 bg-teal-50 rounded-xl p-2 mt-4 text-center">
            <p className="text-xs text-teal-600 font-medium">{minDelay}–{maxDelay}s</p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex gap-3">
        <button onClick={() => setStep('compose')} className="px-5 py-3 border border-slate-200 text-slate-600 rounded-xl font-medium text-sm hover:bg-slate-50">
          {lbl.back}
        </button>
        <button
          onClick={startSending}
          disabled={selectedIds.size === 0}
          className="flex-1 py-3 bg-green-500 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl font-bold text-sm hover:bg-green-600 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
        >
          <Send size={16} /> {lbl.startCampaign} ({selectedIds.size})
        </button>
      </div>
    </div>
  );

  // ─── Step: Send ────────────────────────────────────────────────────────────
  const renderSend = () => {
    const currentResult = results[currentIdx];

    return (
      <div className="space-y-5">
        {/* Stats cards */}
        <div className="grid grid-cols-4 gap-3">
          {[
            { label: lbl.total, value: results.length, color: 'slate' },
            { label: lbl.sent, value: sentCount, color: 'teal' },
            { label: lbl.failed, value: failedCount, color: 'red' },
            { label: lbl.skipped, value: skippedCount, color: 'amber' },
          ].map(({ label, value, color }) => (
            <div key={label} className="bg-white rounded-2xl border border-slate-200 p-3 text-center shadow-sm">
              <p className={`text-2xl font-bold text-${color}-600`}>{value}</p>
              <p className="text-xs text-slate-400 mt-0.5">{label}</p>
            </div>
          ))}
        </div>

        {/* Progress bar */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-slate-700">
              {Math.round(progress)}%
            </span>
            {sending && (
              <span className="text-xs text-slate-400 flex items-center gap-1">
                <Loader2 size={12} className="animate-spin" />
                {lbl.currentlySending} <strong>{currentResult?.name}</strong>
              </span>
            )}
          </div>
          <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-teal-400 to-emerald-500 transition-all duration-500 rounded-full"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Control buttons */}
        {sending && (
          <div className="flex gap-3">
            <button onClick={togglePause} className={`flex-1 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-colors ${paused ? 'bg-teal-600 text-white hover:bg-teal-700' : 'bg-amber-100 text-amber-700 hover:bg-amber-200'}`}>
              {paused ? <><Play size={16} /> {lbl.resume}</> : <><Pause size={16} /> {lbl.pause}</>}
            </button>
            <button onClick={stopCampaign} className="flex-1 py-3 bg-red-50 text-red-600 rounded-xl font-bold text-sm hover:bg-red-100 transition-colors flex items-center justify-center gap-2">
              <XCircle size={16} /> {lbl.stop}
            </button>
          </div>
        )}

        {/* Finished */}
        {isFinished && (
          <div className="bg-gradient-to-br from-teal-500 to-emerald-600 rounded-3xl p-6 text-white text-center shadow-lg shadow-teal-200">
            <CheckCheck size={40} className="mx-auto mb-3 opacity-90" />
            <h3 className="text-xl font-bold mb-1">{lbl.done}</h3>
            <p className="text-white/70 text-sm mb-5">
              {lang === 'fr' ? `${sentCount} envoyés · ${failedCount} échoués · ${skippedCount} ignorés` :
               lang === 'ar' ? `${sentCount} تم الإرسال · ${failedCount} فشل · ${skippedCount} تخطي` :
               `${sentCount} sent · ${failedCount} failed · ${skippedCount} skipped`}
            </p>
            <div className="flex gap-2">
              <button onClick={downloadReport} className="flex-1 bg-white/20 hover:bg-white/30 text-white text-sm font-medium py-2 px-3 rounded-xl flex items-center justify-center gap-1 transition-colors">
                <Download size={14} /> {lbl.downloadReport}
              </button>
              <button onClick={resetCampaign} className="flex-1 bg-white text-teal-700 text-sm font-bold py-2 px-3 rounded-xl hover:bg-teal-50 transition-colors">
                {lbl.newCampaign}
              </button>
            </div>
          </div>
        )}

        {/* Results log */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {results.map((r, idx) => (
              <div key={r.contactId} className={`flex items-center gap-3 px-4 py-3 ${idx === currentIdx && sending ? 'bg-teal-50' : ''}`}>
                <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  r.status === 'sent' ? 'bg-green-100' :
                  r.status === 'failed' ? 'bg-red-100' :
                  r.status === 'skipped' ? 'bg-amber-100' :
                  r.status === 'sending' ? 'bg-blue-100' :
                  'bg-slate-100'
                }`}>
                  {r.status === 'sent' && <CheckCircle size={14} className="text-green-600" />}
                  {r.status === 'failed' && <XCircle size={14} className="text-red-500" />}
                  {r.status === 'skipped' && <SkipForward size={14} className="text-amber-500" />}
                  {r.status === 'sending' && <Loader2 size={14} className="text-blue-500 animate-spin" />}
                  {r.status === 'pending' && <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-800 truncate">{r.name}</p>
                  <p className="text-xs text-slate-400 font-mono" dir="ltr">{r.phone}</p>
                </div>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                  r.status === 'sent' ? 'bg-green-50 text-green-700' :
                  r.status === 'failed' ? 'bg-red-50 text-red-600' :
                  r.status === 'skipped' ? 'bg-amber-50 text-amber-600' :
                  r.status === 'sending' ? 'bg-blue-50 text-blue-600' :
                  'bg-slate-100 text-slate-400'
                }`}>
                  {r.status === 'failed' && r.error ? r.error.slice(0, 30) : r.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  // ─── Main render ───────────────────────────────────────────────────────────
  return (
    <div className="p-6 max-w-2xl mx-auto" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 bg-gradient-to-br from-teal-500 to-emerald-600 rounded-2xl flex items-center justify-center shadow-lg shadow-teal-200">
            <Send size={18} className="text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{lbl.title}</h1>
            <p className="text-sm text-slate-500">{lbl.sub}</p>
          </div>
        </div>

        {/* Status pill */}
        <div className="mt-3">
          {waStatus === 'connected' ? (
            <span className="inline-flex items-center gap-1.5 bg-green-50 border border-green-200 text-green-700 text-xs font-medium px-3 py-1 rounded-full">
              <Wifi size={12} /> WhatsApp connecté
            </span>
          ) : waStatus === 'connecting' ? (
            <span className="inline-flex items-center gap-1.5 bg-amber-50 border border-amber-200 text-amber-700 text-xs font-medium px-3 py-1 rounded-full">
              <Loader2 size={12} className="animate-spin" /> Connexion…
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 text-red-600 text-xs font-medium px-3 py-1 rounded-full">
              <WifiOff size={12} /> Non connecté
            </span>
          )}
        </div>
      </div>

      {/* Step bar */}
      <StepBar steps={steps} current={step} />

      {/* Step content */}
      {step === 'connect' && renderConnect()}
      {step === 'compose' && renderCompose()}
      {step === 'contacts' && renderContacts()}
      {step === 'send' && renderSend()}
    </div>
  );
};

export default WhatsAppCampaign;
