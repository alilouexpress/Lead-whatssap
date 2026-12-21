/**
 * Configuration d'accès au serveur WhatsApp local (whatsapp-server/, port 3001).
 *
 * Centralisé ici parce que la valeur était dupliquée dans geminiService.ts et
 * WhatsAppCampaign.tsx : deux copies d'un secret, c'est deux endroits à corriger
 * le jour où il tourne.
 */

export const SERVER = 'http://localhost:3001';

/**
 * Secret partagé avec le serveur d'envoi, injecté au build par Vite.
 *
 * Aucune valeur de repli : les versions précédentes retombaient sur
 * `'leadsup-dev-token'`, une chaîne présente en clair dans le code source et
 * donc connue de quiconque a lu le dépôt. Le serveur refuse désormais ce token
 * (voir whatsapp-server/server.js, LEAKED_DEFAULT_TOKEN) — le garder ici ne
 * ferait que transformer « configuration absente » en « 401 inexpliqué ».
 */
export const API_TOKEN = (import.meta.env.VITE_WHATSAPP_TOKEN || '').trim();

// Signalé une seule fois au chargement du module, et non à chaque requête : sans
// ce token toutes les requêtes reçoivent 401, et le message du serveur seul ne
// dit pas où se trouve la configuration manquante. On n'interrompt pas
// l'application pour autant — contacts, import CSV et statistiques n'ont pas
// besoin du serveur d'envoi.
if (!API_TOKEN) {
  console.error(
    'VITE_WHATSAPP_TOKEN absent : les fonctions WhatsApp et IA renverront 401. ' +
    'Renseignez-le dans .env.local (voir .env.example) puis relancez `npm run dev` — ' +
    'les variables VITE_* sont figées au démarrage de Vite.'
  );
}

/** En-têtes d'authentification, fusionnés avec ceux fournis par l'appelant. */
export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { 'X-Auth-Token': API_TOKEN, ...extra };
}
