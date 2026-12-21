#!/bin/bash
# ============================================
# LeadsUp - Démarrage WhatsApp Server
# ============================================
echo ""
echo "╔══════════════════════════════════════════╗"
echo "║   LeadsUp WhatsApp Server - Démarrage    ║"
echo "╚══════════════════════════════════════════╝"
echo ""

# Vérifier Node.js
if ! command -v node &> /dev/null; then
  echo "❌ Node.js non trouvé. Installez-le depuis https://nodejs.org"
  exit 1
fi

echo "✅ Node.js $(node --version) détecté"
echo ""

# Installer les dépendances si absent
if [ ! -d "whatsapp-server/node_modules" ]; then
  echo "📦 Installation des dépendances WhatsApp (première fois)..."
  cd whatsapp-server && npm install && cd ..
  echo ""
fi

echo "🚀 Démarrage du serveur WhatsApp sur http://localhost:3001"
echo "   → Dans un AUTRE terminal: npm run dev"
echo "   → Puis ouvrez http://localhost:3000 dans votre navigateur"
echo "   → Cliquez sur 'WhatsApp' dans la sidebar"
echo "   → Scannez le QR code avec votre téléphone"
echo ""

node whatsapp-server/server.js
