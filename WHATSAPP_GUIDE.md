# 📱 Guide WhatsApp Campaign — LeadsUp

## Ce qui a été ajouté à votre projet

### Fichiers créés
- `whatsapp-server/server.js` → Serveur Node.js (Baileys) qui gère la connexion WhatsApp réelle
- `whatsapp-server/package.json` → Dépendances du serveur
- `components/WhatsAppCampaign.tsx` → Nouvelle interface de campagne automatique
- `start-whatsapp.sh` → Script de démarrage rapide

### Fichiers modifiés (touches minimales)
- `types.ts` → Ajout de `'whatsapp'` dans `ViewState`
- `components/Sidebar.tsx` → Ajout du lien "WhatsApp" avec badge NEW
- `App.tsx` → Ajout de la route `whatsapp` → `<WhatsAppCampaign />`

---

## 🚀 Comment démarrer AUJOURD'HUI

Vous avez besoin de **2 terminaux** ouverts en même temps.

### Terminal 1 — Serveur WhatsApp
```bash
node whatsapp-server/server.js
```
Ou utilisez le script :
```bash
bash start-whatsapp.sh
```

### Terminal 2 — Application React
```bash
npm run dev
```

---

## 📋 Étapes dans l'interface

1. **Ouvrez** `http://localhost:5173`
2. **Cliquez** sur "WhatsApp" dans la sidebar gauche (avec badge NEW)
3. **Scannez** le QR code affiché avec votre téléphone :
   - Ouvrez WhatsApp sur votre téléphone
   - Appuyez sur ⋮ → "Appareils liés" → "Lier un appareil"
   - Scannez le QR code à l'écran
4. ✅ **Connecté !** Votre nom et numéro apparaissent
5. **Cliquez Suivant** → Rédigez votre message
6. **Ajoutez** une image ou vidéo (optionnel, max 50MB)
7. **Sélectionnez** vos contacts
8. **Configurez** le délai (5–12s recommandé)
9. **Lancez** la campagne → Les messages partent automatiquement !

---

## 💡 Variables dans le message

```
Bonjour {name}, nous avons une offre spéciale pour vous...
```

`{name}` sera remplacé par le nom de chaque contact automatiquement.

---

## ⚠️ Points importants

### Délai entre messages
- **Minimum recommandé : 5 secondes**
- **Pour des listes > 50 contacts : 10–20 secondes**
- Trop rapide → WhatsApp peut temporairement bloquer les envois

### Session persistante
- La session WhatsApp est sauvegardée dans `whatsapp-server/auth_session/`
- Vous n'avez **pas besoin** de re-scanner le QR code à chaque démarrage
- Redémarrez simplement `node whatsapp-server/server.js`

### Types de fichiers supportés
- ✅ Images : JPG, PNG, GIF, WebP
- ✅ Vidéos : MP4, MOV, AVI
- ✅ Audio : MP3, OGG, M4A
- ✅ Documents : PDF, Word, Excel, PowerPoint
- Max : **50MB par fichier**

---

## 🔧 Dépannage

**QR code ne s'affiche pas ?**
→ Vérifiez que `node whatsapp-server/server.js` est lancé
→ Vérifiez que le port 3001 est libre

**"WhatsApp server offline" dans l'interface ?**
→ Le serveur Node.js n'est pas démarré, lancez-le dans un terminal

**Envoi échoue sur certains contacts ?**
→ Vérifiez que le numéro est au format international (ex: 213XXXXXXXXX)
→ Certains numéros ne sont pas sur WhatsApp

**Session expirée ?**
→ Supprimez `whatsapp-server/auth_session/` et re-scannez le QR

---

## Architecture

```
LeadsUp
├── Front React (Vite) — port 5173
│   ├── Lead Finder [INTACT]
│   ├── Contacts [INTACT]
│   ├── Dashboard [INTACT]
│   ├── Bulk Sender [INTACT]
│   └── WhatsApp Campaign [NOUVEAU] ←────────────┐
│                                                 │
└── WhatsApp Server (Node.js) — port 3001        │
    └── Baileys (connexion WhatsApp réelle) ───────┘
        Endpoints:
        GET  /status   → état + QR code
        POST /send     → envoyer message + media
        POST /logout   → déconnecter
        POST /reconnect → reconnecter
```
