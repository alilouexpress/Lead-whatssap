/**
 * Libellés de l'écran Campagne WhatsApp.
 *
 * Extraits du composant pour deux raisons. D'abord la taille : la table occupait
 * une cinquantaine de lignes au milieu du rendu. Ensuite la forme : chaque clé
 * était écrite `{ en: …, fr: …, ar: … }[lb]`, ce qui reconstruisait une
 * quarantaine d'objets à chaque rendu, soit à chaque frappe dans la zone de
 * message. Ici les trois jeux sont construits une fois au chargement du module.
 *
 * Volontairement séparé de translations.ts : ce fichier-là est partagé par tous
 * les écrans et contient déjà des clés `contacts`, `sent` ou `settings` dont le
 * sens diffère du nôtre. Y verser ces libellés demanderait de préfixer chaque
 * clé pour éviter de changer le texte d'un autre écran par accident.
 */

import { Language } from '../types';

export interface CampaignLabels {
  title: string;
  sub: string;

  // Étapes
  stepConnect: string;
  stepCompose: string;
  stepContacts: string;
  stepSend: string;

  // Connexion
  scanQr: string;
  scanQrDesc: string;
  connectedAs: string;
  disconnect: string;
  reconnect: string;
  next: string;
  serverOffline: string;
  serverOfflineShort: string;
  starting: string;
  connecting: string;
  qrExpires: string;
  confirmDisconnect: string;
  disconnectFailed: string;
  logoutPartial: string;
  reconnectFailed: string;

  // Message
  messageLabel: string;
  messagePlaceholder: string;
  mediaLabel: string;
  tipVariables: string;
  preview: string;
  /** Contient `{max}`, remplacé par la taille maximale en Mo. */
  fileTooLarge: string;

  // Contacts
  selectContacts: string;
  searchContacts: string;
  selectAll: string;
  deselectAll: string;
  noContacts: string;
  delayLabel: string;
  delayDesc: string;
  startCampaign: string;

  // Envoi
  total: string;
  sent: string;
  failed: string;
  skipped: string;
  pause: string;
  resume: string;
  stop: string;
  newCampaign: string;
  downloadReport: string;
  done: string;
  currentlySending: string;
  back: string;
}

const EN: CampaignLabels = {
  title: 'WhatsApp Campaign',
  sub: 'Send bulk messages with text and media.',

  stepConnect: 'Connect',
  stepCompose: 'Message',
  stepContacts: 'Contacts',
  stepSend: 'Send',

  scanQr: 'Scan QR Code',
  scanQrDesc: 'Open WhatsApp → ⋮ → Linked Devices → Link a Device',
  connectedAs: 'Connected as',
  disconnect: 'Disconnect',
  reconnect: 'Reconnect',
  next: 'Next →',
  serverOffline: 'WhatsApp server offline — run: node whatsapp-server/server.js',
  serverOfflineShort: 'Server offline',
  starting: 'Starting…',
  connecting: 'Connecting…',
  qrExpires: 'QR code expires in 60 seconds',
  confirmDisconnect: 'Disconnect WhatsApp?',
  disconnectFailed: 'Disconnect failed — the server did not confirm. Still connected.',
  logoutPartial: 'Disconnected, but the local credentials could not be erased. Check the server log.',
  reconnectFailed: 'Reconnect request failed — is the server running?',

  messageLabel: 'Message',
  messagePlaceholder: 'Hello {name}, we have a special offer for you…',
  mediaLabel: 'Attach Image, Video or Document',
  tipVariables: 'Use {name} to personalize each message.',
  preview: 'Preview',
  fileTooLarge: 'File too large (max {max}MB)',

  selectContacts: 'Select Recipients',
  searchContacts: 'Search by name, phone, category…',
  selectAll: 'Select all',
  deselectAll: 'Clear',
  noContacts: 'No contacts match your search.',
  delayLabel: 'Delay between messages',
  delayDesc: 'Random delay prevents WhatsApp from blocking your number.',
  startCampaign: 'Launch Campaign',

  total: 'Total',
  sent: 'Sent',
  failed: 'Failed',
  skipped: 'Skipped',
  pause: 'Pause',
  resume: 'Resume',
  stop: 'Stop',
  newCampaign: 'New Campaign',
  downloadReport: 'Download Report',
  done: 'Campaign Complete!',
  currentlySending: 'Sending to:',
  back: '← Back',
};

const FR: CampaignLabels = {
  title: 'Campagne WhatsApp',
  sub: 'Envoyez des messages groupés avec texte et médias.',

  stepConnect: 'Connexion',
  stepCompose: 'Message',
  stepContacts: 'Contacts',
  stepSend: 'Envoi',

  scanQr: 'Scanner le QR Code',
  scanQrDesc: 'Ouvrez WhatsApp → ⋮ → Appareils liés → Lier un appareil',
  connectedAs: 'Connecté en tant que',
  disconnect: 'Déconnecter',
  reconnect: 'Reconnecter',
  next: 'Suivant →',
  serverOffline: 'Serveur WhatsApp hors ligne — lancez: node whatsapp-server/server.js',
  serverOfflineShort: 'Serveur hors ligne',
  starting: 'Démarrage…',
  connecting: 'Connexion en cours…',
  qrExpires: 'Le QR code expire dans 60 secondes',
  confirmDisconnect: 'Déconnecter WhatsApp ?',
  disconnectFailed: 'Déconnexion échouée — le serveur n\'a pas confirmé. Toujours connecté.',
  logoutPartial: 'Déconnecté, mais les credentials locaux n\'ont pas pu être effacés. Vérifiez le journal du serveur.',
  reconnectFailed: 'La demande de reconnexion a échoué — le serveur est-il lancé ?',

  messageLabel: 'Message',
  messagePlaceholder: 'Bonjour {name}, nous avons une offre spéciale pour vous…',
  mediaLabel: 'Joindre Image, Vidéo ou Document',
  tipVariables: 'Utilisez {name} pour personnaliser chaque message.',
  preview: 'Aperçu',
  fileTooLarge: 'Fichier trop grand (max {max} Mo)',

  selectContacts: 'Choisir les destinataires',
  searchContacts: 'Chercher par nom, téléphone, catégorie…',
  selectAll: 'Tout sélectionner',
  deselectAll: 'Effacer',
  noContacts: 'Aucun contact trouvé.',
  delayLabel: 'Délai entre les messages',
  delayDesc: 'Le délai aléatoire protège votre numéro WhatsApp.',
  startCampaign: 'Lancer la campagne',

  total: 'Total',
  sent: 'Envoyés',
  failed: 'Échoués',
  skipped: 'Ignorés',
  pause: 'Pause',
  resume: 'Reprendre',
  stop: 'Arrêter',
  newCampaign: 'Nouvelle campagne',
  downloadReport: 'Télécharger le rapport',
  done: 'Campagne terminée !',
  currentlySending: 'Envoi en cours vers :',
  back: '← Retour',
};

const AR: CampaignLabels = {
  title: 'حملة واتساب',
  sub: 'أرسل رسائل جماعية مع نصوص ووسائط.',

  stepConnect: 'الاتصال',
  stepCompose: 'الرسالة',
  stepContacts: 'جهات الاتصال',
  stepSend: 'الإرسال',

  scanQr: 'مسح رمز QR',
  scanQrDesc: 'افتح واتساب ← ⋮ ← الأجهزة المرتبطة ← ربط جهاز',
  connectedAs: 'متصل بحساب',
  disconnect: 'قطع الاتصال',
  reconnect: 'إعادة الاتصال',
  next: '← التالي',
  serverOffline: 'خادم واتساب غير متصل — شغّل: node whatsapp-server/server.js',
  serverOfflineShort: 'الخادم غير متاح',
  starting: 'يبدأ…',
  connecting: 'جاري الاتصال…',
  qrExpires: 'رمز QR ينتهي خلال 60 ثانية',
  confirmDisconnect: 'قطع الاتصال بواتساب؟',
  disconnectFailed: 'فشل قطع الاتصال — لم يؤكد الخادم. لا يزال متصلاً.',
  logoutPartial: 'تم قطع الاتصال، لكن لم يتم حذف بيانات الاعتماد المحلية. راجع سجل الخادم.',
  reconnectFailed: 'فشل طلب إعادة الاتصال — هل الخادم يعمل؟',

  messageLabel: 'الرسالة',
  messagePlaceholder: 'مرحباً {name}، لدينا عرض خاص لك…',
  mediaLabel: 'إرفاق صورة أو فيديو أو مستند',
  tipVariables: 'استخدم {name} لتخصيص كل رسالة.',
  preview: 'معاينة',
  fileTooLarge: 'الملف كبير جداً (الحد {max} ميغابايت)',

  selectContacts: 'اختر المستلمين',
  searchContacts: 'البحث بالاسم أو الهاتف أو الفئة…',
  selectAll: 'تحديد الكل',
  deselectAll: 'إلغاء التحديد',
  noContacts: 'لا توجد جهات اتصال مطابقة.',
  delayLabel: 'التأخير بين الرسائل',
  delayDesc: 'التأخير العشوائي يحمي رقمك من الحظر.',
  startCampaign: 'إطلاق الحملة',

  total: 'المجموع',
  sent: 'تم الإرسال',
  failed: 'فشل',
  skipped: 'تخطي',
  pause: 'إيقاف مؤقت',
  resume: 'استئناف',
  stop: 'إيقاف',
  newCampaign: 'حملة جديدة',
  downloadReport: 'تنزيل التقرير',
  done: 'اكتملت الحملة!',
  currentlySending: 'جاري الإرسال إلى:',
  back: 'رجوع →',
};

const BY_LANGUAGE: Record<string, CampaignLabels> = { en: EN, fr: FR, ar: AR };

/** Jeu de libellés pour la langue demandée ; anglais pour toute autre valeur. */
export function createCampaignLabels(lang: Language): CampaignLabels {
  return BY_LANGUAGE[lang] ?? EN;
}
