# 🚀 LeadsUp — Guide d'aide

> Fichier d'aide simplifié. Pour les détails techniques :
> [WHATSAPP_GUIDE.md](WHATSAPP_GUIDE.md) (onglet WhatsApp) et
> [backend/README.md](backend/README.md) (base MySQL).

---

## 1. À quoi sert LeadsUp ?

LeadsUp sert à **trouver des clients potentiels près de vous, puis à leur envoyer
un message WhatsApp** — sans les saisir un par un.

Le principe tient en trois temps :

```
   ①  TROUVER              ②  ORGANISER            ③  ENVOYER
   ───────────             ────────────            ──────────
   L'IA cherche les        Les prospects sont      Un message est envoyé
   commerces sur une       rangés, triés, et       à toute la liste,
   carte (dentistes,       marqués (nouveau,       personnalisé avec le
   pharmacies…)            intéressé, converti)    nom de chacun
```

L'application parle **trois langues** : français, anglais et arabe (avec mise en
page de droite à gauche). Le choix se fait dans *Settings*.

---

## 2. Le projet est en trois morceaux

| # | Morceau | Rôle | Port | Obligatoire ? |
|---|---------|------|------|---------------|
| 1 | **Application React** | L'interface que vous voyez | `3000` | ✅ Oui |
| 2 | **Serveur WhatsApp** (Node) | Envoi automatique + recherche IA | `3001` | ⚠️ Pour l'IA et l'envoi auto |
| 3 | **Backend PHP/MySQL** | Partager les contacts entre plusieurs postes | `80` | ❌ Non, optionnel |

**Par défaut, vos contacts sont stockés dans votre navigateur** (IndexedDB) — rien
à installer, mais les données restent sur ce poste et dans ce navigateur.
Le morceau 3 ne sert que si vous voulez une base partagée.

---

## 3. Démarrer le projet

### Ce qu'il faut avant

- **Node.js** installé ([nodejs.org](https://nodejs.org))
- Le fichier **`.env.local`** rempli à la racine du projet.
  S'il manque, copiez le modèle : `cp .env.example .env.local`
  Trois valeurs comptent :

  | Clé | À quoi ça sert |
  |-----|----------------|
  | `WHATSAPP_TOKEN` | Mot de passe du serveur d'envoi |
  | `VITE_WHATSAPP_TOKEN` | **La même valeur**, côté application |
  | `GEMINI_API_KEY` | Clé Google AI pour la recherche IA |

  > ⚠️ `WHATSAPP_TOKEN` et `VITE_WHATSAPP_TOKEN` doivent être **identiques**.
  > S'ils diffèrent, tout renvoie une erreur 401.
  > Pour générer un token solide :
  > `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

### La première fois seulement — installer

```bash
npm install
```

```bash
cd whatsapp-server && npm install
```

### À chaque démarrage — deux terminaux

**Terminal 1 — le serveur WhatsApp :**

```bash
node whatsapp-server/server.js
```

**Terminal 2 — l'application :**

```bash
npm run dev
```

Puis ouvrez **http://localhost:3000** dans votre navigateur.

> 💡 **Après toute modification de `.env.local`, redémarrez les deux.**
> Les variables `VITE_*` sont figées au démarrage : recharger la page ne suffit pas.

---

## 4. Les écrans, un par un

### 🏠 Dashboard — la vue d'ensemble

Le point de départ : combien de contacts, combien de messages envoyés, et les
derniers ajouts.

![Dashboard](docs/images/01-dashboard.png)

### 🔍 Lead Finder — trouver des prospects avec l'IA

Vous tapez un **métier** (« dentiste ») et un **lieu** (« Alger »), puis l'IA
renvoie une liste de commerces avec leur téléphone et leur adresse.

La **carte** sert à viser précisément : déplacez-la, et la recherche part du
centre affiché. Vous cochez ensuite les fiches à garder et vous les enregistrez.

![Lead Finder](docs/images/02-lead-finder.png)

> Cet écran a besoin du **serveur WhatsApp démarré** (c'est lui qui parle à
> Google) et d'une `GEMINI_API_KEY` valide.

### 👥 Contacts — votre base

La liste complète. On peut y chercher, filtrer, changer le statut d'un prospect
(*nouveau → contacté → intéressé → converti*), importer un fichier CSV, ou
exporter la liste.

### 📤 Bulk Sender — envoi assisté

Vous écrivez **un** message, l'application l'envoie à toute la liste en
remplaçant le nom de chaque destinataire. Elle ouvre WhatsApp pour chaque
contact, vous validez, et un rapport final récapitule tout.

![Bulk Sender](docs/images/03-bulk-sender.png)

### 💬 WhatsApp — envoi automatique

L'onglet le plus puissant : votre compte WhatsApp est relié une fois par **QR
code**, puis les messages partent tout seuls, avec pièces jointes possibles.

Voir [WHATSAPP_GUIDE.md](WHATSAPP_GUIDE.md) pour le détail.

### ⚙️ Settings — réglages

La **langue** (français / anglais / العربية) et, si vous en voulez une, la
connexion à la **base MySQL**.

---

## 5. Deux façons d'envoyer — ne pas confondre

C'est la confusion la plus fréquente dans ce projet :

| | 📤 **Bulk Sender** | 💬 **WhatsApp** |
|---|---|---|
| Comment ça marche | Ouvre WhatsApp, vous cliquez « envoyer » | Envoie tout seul |
| Serveur 3001 requis | ❌ Non | ✅ Oui |
| QR code à scanner | ❌ Non | ✅ Une fois |
| Pièces jointes | ❌ Non | ✅ Oui |
| Risque de blocage | Faible | Plus élevé (respectez les délais) |

**Si vous débutez, commencez par Bulk Sender** : rien à configurer, et aucun
risque pour votre compte.

---

## 6. Problèmes fréquents

| Ce que vous voyez | Pourquoi | Quoi faire |
|---|---|---|
| `Failed to fetch` dans Lead Finder | Le serveur 3001 n'est pas démarré | Lancez `node whatsapp-server/server.js` |
| Erreur `401` partout | Les deux tokens diffèrent | Alignez `WHATSAPP_TOKEN` et `VITE_WHATSAPP_TOKEN`, puis **redémarrez les deux** |
| Le serveur refuse de démarrer | `WHATSAPP_TOKEN` absent ou trop faible | Générez-en un vrai (voir §3) |
| Le QR code revient sans arrêt | Session WhatsApp perdue | Rescannez ; c'est normal après un `logout` |
| Les fonctions IA ne répondent pas | `GEMINI_API_KEY` absente ou invalide | Vérifiez la clé sur [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| Mes contacts ont disparu | Ils vivent dans **ce** navigateur | Même navigateur, même profil — ou passez à MySQL (§2) |
| J'ouvre localhost:3000 et je vois **une autre application** | Un autre projet occupe déjà le port 3000. Sous Windows, Vite démarre quand même et annonce « ready » : c'est l'autre app qui répond | Voir §6.1 ci-dessous |

### 6.1 Vérifier qui occupe le port 3000

C'est le piège le plus sournois : Vite affiche `ready in … ➜ Local: http://localhost:3000/`
et pourtant le navigateur montre autre chose. Diagnostic :

```bash
netstat -ano | grep LISTENING | grep :3000
```

- **Une seule ligne** → tout va bien, c'est LeadsUp.
- **Deux lignes ou plus** → un autre projet tient le port. Notez le PID de la ligne
  qui n'est pas la vôtre, identifiez-le, puis fermez cette application :

```bash
tasklist //FI "PID eq LE_PID" //FO LIST
```

Fermez cette autre application, **ou** changez `port: 3000` dans `vite.config.ts`
(par exemple `3005`) — le serveur WhatsApp reste sur 3001 dans les deux cas.

---

## 7. Vérifier que tout va bien

```bash
npx vitest run
```

354 tests doivent passer.

> **Si vous voyez moins de tests et des « Errors »** : ce n'est probablement pas une
> régression. La suite lance de vrais serveurs HTTP et une vraie IndexedDB ; quand la
> machine est saturée (autres serveurs de dev ouverts), certains hooks dépassent leur
> délai et des fichiers sont abandonnés. Repère : la durée passe d'environ 27 s à plus
> de 70 s. Fermez les autres serveurs de dev et relancez.

Pour la base MySQL, si vous l'utilisez :

```bash
/c/xampp/php/php.exe backend/test-api.php http://127.0.0.1:8899/api.php
```

---

## 8. Règles de prudence

- 🔒 **Ne partagez jamais `.env.local`.** Il contient vos secrets. Il est déjà
  exclu de git.
- 📵 **Espacez vos envois.** Un envoi massif et instantané fait bannir un compte
  WhatsApp. Les délais par défaut sont là pour ça.
- 💾 **Sauvegardez vos contacts** (bouton *Export* dans Contacts) : un navigateur
  vidé, et la base locale disparaît avec lui.
- ⚖️ **Demandez le consentement.** Le démarchage non sollicité est encadré par la
  loi dans la plupart des pays.
