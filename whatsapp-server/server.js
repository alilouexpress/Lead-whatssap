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
const AUTH_FOLDER = path.join(__dirname, 'auth_session');
const UPLOAD_FOLDER = path.join(__dirname, 'uploads');

if (!fs.existsSync(AUTH_FOLDER)) fs.mkdirSync(AUTH_FOLDER, { recursive: true });
if (!fs.existsSync(UPLOAD_FOLDER)) fs.mkdirSync(UPLOAD_FOLDER, { recursive: true });

// ─── State ────────────────────────────────────────────────────────────────────
let sock = null;
let currentQR = null;
let connectionState = 'disconnected'; // 'disconnected' | 'connecting' | 'connected'
let connectionInfo = null; // { phone, name, picture, connectedAt }
let reconnectTimer = null;

// ─── Express ──────────────────────────────────────────────────────────────────
const app = express();
app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '50mb' }));

// Multer pour les fichiers media
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_FOLDER),
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, unique + path.extname(file.originalname));
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB max
});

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

      console.log(`✅ WhatsApp connecté: ${connectionInfo?.name} (${connectionInfo?.phone})`);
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
        console.log('🔄 Reconnexion dans 3 secondes...');
        reconnectTimer = setTimeout(() => connectToWhatsApp(), 3000);
      } else {
        // Session expirée → supprimer les credentials
        console.log('🗑️  Session expirée, suppression des credentials...');
        try {
          fs.rmSync(AUTH_FOLDER, { recursive: true, force: true });
          fs.mkdirSync(AUTH_FOLDER, { recursive: true });
        } catch {}
      }
    }
  });
}

// Démarrage automatique de la connexion WhatsApp
connectToWhatsApp().catch(console.error);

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
    try {
      fs.rmSync(AUTH_FOLDER, { recursive: true, force: true });
      fs.mkdirSync(AUTH_FOLDER, { recursive: true });
    } catch {}

    // Relancer pour afficher un nouveau QR
    setTimeout(() => connectToWhatsApp().catch(console.error), 500);

    res.json({ ok: true, message: 'Déconnecté avec succès' });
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
      try { sock.end(); } catch {}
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
app.post('/send', upload.single('file'), async (req, res) => {
  // Vérification connexion
  if (connectionState !== 'connected' || !sock) {
    // Nettoyer le fichier uploadé si présent
    if (req.file) {
      try { fs.unlinkSync(req.file.path); } catch {}
    }
    return res.status(503).json({
      ok: false,
      error: 'WhatsApp non connecté. Scannez le QR code d\'abord.'
    });
  }

  const { phone, message, caption } = req.body;

  if (!phone) {
    if (req.file) { try { fs.unlinkSync(req.file.path); } catch {} }
    return res.status(400).json({ ok: false, error: 'Numéro de téléphone manquant.' });
  }

  // Normalisation du numéro WhatsApp
  let cleanPhone = phone.replace(/\D/g, '');
  if (!cleanPhone.endsWith('@s.whatsapp.net')) {
    cleanPhone = cleanPhone + '@s.whatsapp.net';
  }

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
      try { fs.unlinkSync(filePath); } catch {}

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
    if (req.file) {
      try { fs.unlinkSync(req.file.path); } catch {}
    }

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

// ─── Start ────────────────────────────────────────────────────────────────────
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
