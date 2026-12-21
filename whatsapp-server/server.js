/**
 * LeadsUp WhatsApp Server
 * Powered by Baileys (@whiskeysockets/baileys)
 * 
 * Endpoints:
 *   GET  /status          → état de la connexion + QR code
 *   POST /logout          → déconnexion
 *   POST /send            → envoi texte + media (multipart/form-data)
 *   GET  /health          → health check
 */

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');

// Vrai uniquement quand ce fichier est lancé directement (`node server.js`).
// Importé — par un test, par un autre module — on ne charge pas .env.local, on
// n'ouvre pas de session WhatsApp et on ne prend pas le port : l'appelant garde
// la main sur son environnement.
const IS_ENTRY_POINT = require.main === module;

if (IS_ENTRY_POINT) {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env.local'), override: true });
}

const { findBusinessLeads, improveMessage } = require('./gemini');

// ─── Sécurité ────────────────────────────────────────────────────────────────
// Token partagé : le frontend l'envoie via le header X-Auth-Token.
//
// Aucune valeur de repli, volontairement. Ce token est la seule barrière devant
// /send, /logout et /gemini/* : un client hors navigateur ignore le CORS. Une
// valeur écrite ici serait publique, et comme `.env.local` n'est pas versionné
// (.gitignore : *.local), un clone neuf démarrerait grand ouvert sans rien
// signaler. Même contrat que la clé Gemini dans gemini.js : absente = on refuse
// de démarrer.
const LEAKED_DEFAULT_TOKEN = 'leadsup-dev-token';
const MIN_TOKEN_LENGTH = 16;

function readApiToken() {
  const token = (process.env.WHATSAPP_TOKEN || '').trim();

  if (!token) {
    throw new Error(
      'WHATSAPP_TOKEN manquant. Ajoutez-le dans .env.local à la racine du projet ' +
      '(voir .env.example), avec la même valeur pour VITE_WHATSAPP_TOKEN.'
    );
  }

  if (token === LEAKED_DEFAULT_TOKEN) {
    throw new Error(
      `WHATSAPP_TOKEN vaut "${LEAKED_DEFAULT_TOKEN}", la valeur de développement ` +
      'présente dans le code source. Remplacez-la par un secret généré.'
    );
  }

  if (token.length < MIN_TOKEN_LENGTH) {
    console.warn(
      `⚠️  WHATSAPP_TOKEN fait moins de ${MIN_TOKEN_LENGTH} caractères. ` +
      'Ce token autorise l\'envoi de messages depuis votre compte : allongez-le.'
    );
  }

  return token;
}

// Évalué au démarrage seulement : à l'import (tests), on laisse l'appelant
// poser son environnement puis appeler readApiToken() lui-même.
const API_TOKEN = IS_ENTRY_POINT ? readApiToken() : (process.env.WHATSAPP_TOKEN || '').trim();
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ||
  'http://localhost:3000,http://localhost:5173,http://192.168.1.69:3000'
).split(',');

// Baileys
const {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} = require('@whiskeysockets/baileys');

const pino = require('pino');

// ─── Config ──────────────────────────────────────────────────────────────────
const PORT = 3001;

// Chemins surchargeables par l'environnement. `auth_session` contient les
// credentials WhatsApp et resetAuthFolder() l'efface : un test qui pointerait sur
// le dossier par défaut détruirait la session de l'utilisateur. Utile aussi pour
// déployer les données hors du dossier de code.
const AUTH_FOLDER = process.env.WHATSAPP_AUTH_FOLDER || path.join(__dirname, 'auth_session');
const UPLOAD_FOLDER = process.env.WHATSAPP_UPLOAD_FOLDER || path.join(__dirname, 'uploads');

if (!fs.existsSync(AUTH_FOLDER)) fs.mkdirSync(AUTH_FOLDER, { recursive: true });
if (!fs.existsSync(UPLOAD_FOLDER)) fs.mkdirSync(UPLOAD_FOLDER, { recursive: true });

// Efface les credentials WhatsApp puis recrée le dossier vide. Retourne false si
// l'effacement a échoué — un dossier verrouillé par un autre processus laisserait
// en place une session que l'appelant croit supprimée, et le taire ferait mentir
// la réponse de /logout sur une opération de sécurité.
function resetAuthFolder() {
  try {
    fs.rmSync(AUTH_FOLDER, { recursive: true, force: true });
    fs.mkdirSync(AUTH_FOLDER, { recursive: true });
    return true;
  } catch (err) {
    console.error(`Session WhatsApp non effacée (${AUTH_FOLDER}):`, err.message);
    return false;
  }
}

// ─── State ────────────────────────────────────────────────────────────────────
let sock = null;
let currentQR = null;
let connectionState = 'disconnected'; // 'disconnected' | 'connecting' | 'connected'
let connectionInfo = null; // { phone, name, picture, connectedAt }
let reconnectTimer = null;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5;

// ─── Express ──────────────────────────────────────────────────────────────────
const app = express();
app.use(cors({ origin: ALLOWED_ORIGINS }));
app.use(express.json({ limit: '50mb' }));

// Middleware d'authentification par token (toutes les routes sauf /health).
// `!API_TOKEN` refuse tout quand aucun token n'est configuré : sinon un en-tête
// vide égalerait une configuration vide, et tout passerait.
app.use((req, res, next) => {
  if (req.path === '/health') return next();
  const token = req.headers['x-auth-token'];
  if (!API_TOKEN || token !== API_TOKEN) {
    return res.status(401).json({ ok: false, error: 'Non autorisé. Token invalide ou manquant.' });
  }
  next();
});

// Rate limiting simple en mémoire pour /send
const sendTimestamps = new Map();
function rateLimitSend(req, res, next) {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const windowMs = 60_000;
  const maxPerWindow = 40; // 40 messages/min max

  const timestamps = (sendTimestamps.get(ip) || []).filter(t => now - t < windowMs);
  if (timestamps.length >= maxPerWindow) {
    return res.status(429).json({
      ok: false,
      error: 'Trop de messages. Réessayez dans une minute.'
    });
  }
  timestamps.push(now);
  sendTimestamps.set(ip, timestamps);
  next();
}

// Multer pour les fichiers media
const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
const ALLOWED_MIME_EXACT = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
];
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_FOLDER),
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, unique + path.extname(file.originalname));
  }
});
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (req, file, cb) => {
    const mime = file.mimetype;
    if (ALLOWED_MIME_PREFIXES.some(p => mime.startsWith(p)) || ALLOWED_MIME_EXACT.includes(mime)) {
      cb(null, true);
    } else {
      cb(new Error('Type de fichier non autorisé.'));
    }
  }
});

// Le fichier reçu est déjà écrit sur disque quand la requête échoue : sans ce
// nettoyage, chaque refus laisserait un résidu dans uploads/.
function discardUpload(req) {
  if (!req.file) return;
  try {
    fs.unlinkSync(req.file.path);
  } catch (err) {
    console.error(`Fichier temporaire non supprimé (${req.file.path}):`, err.message);
  }
}

// ─── Baileys connection ───────────────────────────────────────────────────────
async function connectToWhatsApp() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  connectionState = 'connecting';
  currentQR = null;

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);
  const { version } = await fetchLatestBaileysVersion();

  const logger = pino({ level: 'silent' }); // Silencieux pour ne pas polluer les logs

  sock = makeWASocket({
    version,
    auth: state,
    logger,
    printQRInTerminal: false, // On gère le QR nous-mêmes
    browser: ['LeadsUp', 'Chrome', '120.0.0'],
    connectTimeoutMs: 60_000,
    defaultQueryTimeoutMs: 60_000,
    keepAliveIntervalMs: 30_000,
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });

  // Sauvegarde des credentials à chaque mise à jour
  sock.ev.on('creds.update', saveCreds);

  // Gestion de la connexion
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    // Nouveau QR code
    if (qr) {
      connectionState = 'connecting';
      try {
        currentQR = await QRCode.toDataURL(qr, {
          errorCorrectionLevel: 'H',
          type: 'image/png',
          quality: 0.92,
          margin: 2,
          scale: 8,
          color: { dark: '#128C7E', light: '#FFFFFF' }
        });
        console.log('📱 Nouveau QR Code généré — scannez-le avec WhatsApp');
      } catch (err) {
        console.error('Erreur génération QR:', err);
      }
    }

    // Connexion établie
    if (connection === 'open') {
      currentQR = null;
      reconnectAttempts = 0;
      connectionState = 'connected';
      connectionInfo = { connectedAt: new Date().toISOString() };

      try {
        // Récupérer les infos du profil
        const meId = sock.user?.id;
        if (meId) {
          const jid = meId.replace(/:\d+/, '');
          const phone = jid.split('@')[0];
          const name = sock.user?.name || sock.user?.verifiedName || 'WhatsApp User';

          connectionInfo = {
            phone: '+' + phone,
            name,
            picture: null,
            connectedAt: new Date().toISOString(),
          };

          // Tenter de récupérer la photo de profil
          try {
            const ppUrl = await sock.profilePictureUrl(jid + '@s.whatsapp.net', 'image');
            connectionInfo.picture = ppUrl;
          } catch {
            // Pas de photo, c'est OK
          }
        }
      } catch (err) {
        console.error('Erreur récupération profil:', err);
      }

      if (connectionInfo?.phone) {
        console.log(`✅ WhatsApp connecté: ${connectionInfo.name} (${connectionInfo.phone})`);
      } else {
        console.log('✅ WhatsApp connecté (infos profil en cours de chargement...)');
      }
    }

    // Déconnexion
    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const reason = DisconnectReason;

      connectionState = 'disconnected';
      connectionInfo = null;

      console.log(`🔴 WhatsApp déconnecté. Code: ${statusCode}`);

      // Reconnexion automatique sauf si déconnexion volontaire (logged out)
      if (statusCode !== DisconnectReason.loggedOut && statusCode !== 401) {
        reconnectAttempts += 1;

        // Échecs répétés (ex: code 500) → session probablement corrompue → reset
        if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
          console.log(`⚠️  ${MAX_RECONNECT_ATTEMPTS} échecs consécutifs — réinitialisation de la session...`);
          resetAuthFolder();
          reconnectAttempts = 0;
        }

        const delayMs = Math.min(3000 * reconnectAttempts, 15000);
        console.log(`🔄 Reconnexion dans ${Math.round(delayMs / 1000)} secondes...`);
        reconnectTimer = setTimeout(() => connectToWhatsApp(), delayMs);
      } else {
        // Session expirée → supprimer les credentials
        console.log('🗑️  Session expirée, suppression des credentials...');
        resetAuthFolder();
      }
    }
  });
}

// Démarrage automatique de la connexion WhatsApp — voir IS_ENTRY_POINT plus bas.

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * GET /health
 * Health check simple
 */
app.get('/health', (req, res) => {
  res.json({ ok: true, uptime: process.uptime() });
});

/**
 * GET /status
 * Retourne l'état de la connexion WhatsApp
 */
app.get('/status', (req, res) => {
  res.json({
    state: connectionState,
    qr: currentQR,
    info: connectionInfo,
  });
});

/**
 * POST /logout
 * Déconnecte WhatsApp et supprime la session
 */
app.post('/logout', async (req, res) => {
  try {
    if (sock && connectionState === 'connected') {
      await sock.logout();
    }
    connectionState = 'disconnected';
    connectionInfo = null;
    currentQR = null;

    // Supprimer la session sauvegardée
    const cleared = resetAuthFolder();

    // Relancer pour afficher un nouveau QR
    setTimeout(() => connectToWhatsApp().catch(console.error), 500);

    res.json({
      ok: true,
      cleared,
      message: cleared
        ? 'Déconnecté avec succès'
        : 'Déconnecté, mais les credentials locaux n\'ont pas pu être effacés.',
    });
  } catch (err) {
    console.error('Erreur logout:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * POST /reconnect
 * Force une reconnexion
 */
app.post('/reconnect', async (req, res) => {
  try {
    if (sock) {
      // Fermer un socket déjà mort lève : on continue la reconnexion, mais on
      // trace, sinon un `end()` qui échoue systématiquement (socket bloqué)
      // laisserait deux connexions vivantes sans aucune trace.
      try {
        sock.end();
      } catch (err) {
        console.warn('Fermeture du socket précédent impossible:', err.message);
      }
    }
    connectionState = 'disconnected';
    await connectToWhatsApp();
    res.json({ ok: true, message: 'Reconnexion lancée' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * POST /send
 * Envoie un message WhatsApp (texte + optionnellement un media)
 * 
 * Body (multipart/form-data) :
 *   phone    : string  → numéro de téléphone (ex: "213XXXXXXXXX")
 *   message  : string  → texte du message
 *   file     : File    → (optionnel) image, vidéo, PDF, audio, document
 *   caption  : string  → (optionnel) légende pour media
 */
app.post('/send', rateLimitSend, upload.single('file'), async (req, res) => {
  // Vérification connexion
  if (connectionState !== 'connected' || !sock) {
    discardUpload(req);
    return res.status(503).json({
      ok: false,
      error: 'WhatsApp non connecté. Scannez le QR code d\'abord.'
    });
  }

  const { phone, message, caption } = req.body;

  if (!phone) {
    discardUpload(req);
    return res.status(400).json({ ok: false, error: 'Numéro de téléphone manquant.' });
  }

  // Normalisation en JID WhatsApp. `replace` retirant tout ce qui n'est pas un
  // chiffre, un numéro déjà suffixé arrive ici en chiffres seuls : le suffixe est
  // donc toujours à rajouter. Un numéro sans aucun chiffre donnerait le JID
  // « @s.whatsapp.net » — on le refuse plutôt que de l'envoyer à Baileys.
  const digits = phone.replace(/\D/g, '');
  if (!digits) {
    discardUpload(req);
    return res.status(400).json({ ok: false, error: 'Numéro de téléphone invalide.' });
  }
  const cleanPhone = digits + '@s.whatsapp.net';

  try {
    // ── Envoi avec média ──────────────────────────────────────────────────────
    if (req.file) {
      const filePath = req.file.path;
      const mimeType = req.file.mimetype;
      const fileName = req.file.originalname;
      const fileBuffer = fs.readFileSync(filePath);

      let sentMsg;

      // Image
      if (mimeType.startsWith('image/')) {
        sentMsg = await sock.sendMessage(cleanPhone, {
          image: fileBuffer,
          caption: caption || message || '',
          mimetype: mimeType,
        });
      }
      // Vidéo
      else if (mimeType.startsWith('video/')) {
        sentMsg = await sock.sendMessage(cleanPhone, {
          video: fileBuffer,
          caption: caption || message || '',
          mimetype: mimeType,
        });
      }
      // Audio
      else if (mimeType.startsWith('audio/')) {
        sentMsg = await sock.sendMessage(cleanPhone, {
          audio: fileBuffer,
          mimetype: mimeType,
          ptt: false,
        });
        // Si message texte en plus, l'envoyer séparément
        if (message) {
          await new Promise(r => setTimeout(r, 500));
          await sock.sendMessage(cleanPhone, { text: message });
        }
      }
      // PDF / Document
      else {
        sentMsg = await sock.sendMessage(cleanPhone, {
          document: fileBuffer,
          mimetype: mimeType,
          fileName: fileName,
          caption: caption || message || '',
        });
      }

      // Nettoyer le fichier temporaire
      discardUpload(req);

      return res.json({
        ok: true,
        messageId: sentMsg?.key?.id || null,
        phone: phone,
        type: mimeType.startsWith('image/') ? 'image'
            : mimeType.startsWith('video/') ? 'video'
            : mimeType.startsWith('audio/') ? 'audio'
            : 'document',
      });
    }

    // ── Envoi texte seul ──────────────────────────────────────────────────────
    if (!message || !message.trim()) {
      return res.status(400).json({ ok: false, error: 'Message ou fichier requis.' });
    }

    const sentMsg = await sock.sendMessage(cleanPhone, { text: message });

    return res.json({
      ok: true,
      messageId: sentMsg?.key?.id || null,
      phone: phone,
      type: 'text',
    });

  } catch (err) {
    // Nettoyer le fichier en cas d'erreur
    discardUpload(req);

    console.error(`❌ Erreur envoi vers ${phone}:`, err.message);

    // Codes d'erreur spécifiques
    let errorMessage = err.message;
    if (err.message.includes('not-authorized') || err.message.includes('401')) {
      errorMessage = 'Non autorisé. Reconnectez WhatsApp.';
    } else if (err.message.includes('not on whatsapp')) {
      errorMessage = 'Ce numéro n\'est pas sur WhatsApp.';
    } else if (err.message.includes('rate-overlimit')) {
      errorMessage = 'Trop de messages envoyés. Attendez quelques minutes.';
    }

    return res.status(500).json({ ok: false, error: errorMessage });
  }
});

/**
 * POST /send-bulk
 * Utilitaire: valider les numéros avant envoi
 * (juste ping pour savoir si le numéro existe sur WA)
 */
app.post('/check-phone', async (req, res) => {
  if (connectionState !== 'connected' || !sock) {
    return res.status(503).json({ ok: false, error: 'Non connecté' });
  }
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ ok: false, error: 'phone requis' });

  try {
    const jid = phone.replace(/\D/g, '') + '@s.whatsapp.net';
    const result = await sock.onWhatsApp(jid);
    const exists = result && result.length > 0 && result[0].exists;
    res.json({ ok: true, exists });
  } catch (err) {
    res.json({ ok: false, exists: false, error: err.message });
  }
});

// ─── Routes Gemini (proxy — la clé API reste côté serveur) ───────────────────

/**
 * POST /gemini/find-leads
 * Body JSON : { term, location, page?, coordinates? }
 */
app.post('/gemini/find-leads', async (req, res) => {
  const { term, location, page = 1, coordinates } = req.body || {};
  if (!term || !location) {
    return res.status(400).json({ ok: false, error: 'term et location requis.' });
  }
  try {
    const leads = await findBusinessLeads(term, location, page, coordinates);
    res.json({ ok: true, leads });
  } catch (err) {
    console.error('Erreur Gemini find-leads:', err.message);
    if (err.status === 429) {
      return res.status(429).json({ ok: false, error: err.message });
    }
    // Ne pas exposer le message brut Google au client
    res.status(502).json({ ok: false, error: 'Échec de la recherche IA. Vérifiez la clé GEMINI_API_KEY.' });
  }
});

/**
 * POST /gemini/improve-message
 * Body JSON : { text, tone }
 */
app.post('/gemini/improve-message', async (req, res) => {
  const { text, tone } = req.body || {};
  if (!text) {
    return res.status(400).json({ ok: false, error: 'text requis.' });
  }
  const safeTone = ['professional', 'friendly', 'persuasive'].includes(tone) ? tone : 'professional';
  try {
    const improved = await improveMessage(text, safeTone);
    res.json({ ok: true, text: improved });
  } catch (err) {
    console.error('Erreur Gemini improve-message:', err.message);
    res.status(502).json({ ok: false, error: 'Échec de la réécriture IA.' });
  }
});

// ─── Gestion d'erreurs ───────────────────────────────────────────────────────
// Multer signale ses refus (type interdit, taille dépassée) via next(err). Sans
// ce gestionnaire, Express répond une page HTML 500 : le frontend, qui fait
// `res.json()`, affiche alors une erreur d'analyse à la place d'une cause
// pourtant connue. Enregistré après les routes — Express reconnaît un
// gestionnaire d'erreurs à ses quatre paramètres.
app.use((err, req, res, _next) => {
  discardUpload(req);

  if (err.code === 'LIMIT_FILE_SIZE') {
    const maxMb = Math.round(MAX_UPLOAD_BYTES / 1024 / 1024);
    return res.status(413).json({ ok: false, error: `Fichier trop volumineux (max ${maxMb} Mo).` });
  }

  if (err.message === 'Type de fichier non autorisé.') {
    return res.status(400).json({ ok: false, error: err.message });
  }

  console.error('Erreur non gérée:', err);
  return res.status(500).json({ ok: false, error: 'Erreur interne du serveur.' });
});

// ─── Start ────────────────────────────────────────────────────────────────────
if (IS_ENTRY_POINT) {
  connectToWhatsApp().catch(console.error);

  app.listen(PORT, () => {
    console.log('');
    console.log('╔═══════════════════════════════════════════════╗');
    console.log('║        LeadsUp WhatsApp Server v1.0           ║');
    console.log(`║        http://localhost:${PORT}                   ║`);
    console.log('╚═══════════════════════════════════════════════╝');
    console.log('');
    console.log('📡 Connexion WhatsApp en cours...');
    console.log('   → Ouvrez http://localhost:5173 dans votre navigateur');
    console.log('   → Allez dans "Campagne WhatsApp"');
    console.log('   → Scannez le QR code avec votre téléphone');
    console.log('');
  });
}

// Exporté pour les tests : l'app Express seule, sans écoute réseau ni session
// WhatsApp. `__setStateForTests` remplace l'état interne que les routes lisent.
module.exports = {
  app,
  readApiToken,
  __setStateForTests: (next = {}) => {
    if ('sock' in next) sock = next.sock;
    if ('connectionState' in next) connectionState = next.connectionState;
    if ('connectionInfo' in next) connectionInfo = next.connectionInfo;
    if ('currentQR' in next) currentQR = next.currentQR;
  },
};
