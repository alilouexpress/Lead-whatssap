# Backend LeadsUp — PHP / MySQL

API REST minimale qui remplace le stockage navigateur (IndexedDB) par une base
MySQL partagée. Le frontend fonctionne sans elle : ce backend est **optionnel**,
activé depuis *Paramètres → Connexion Serveur*.

- **Prérequis** : XAMPP (Apache + MySQL). Testé sur PHP 8.0.30 / MariaDB.
- **Sans PDO MySQL**, l'API répond `503` avec un message explicite au lieu de planter.

---

## 1. Publier le dossier sous Apache

C'est l'étape qu'on oublie : le DocumentRoot d'Apache est `C:/xampp/htdocs`,
alors que le projet vit dans `C:\htdocs\leadsup-whatsapp`. Le dossier `backend/`
n'est donc **pas** servi tel quel, et l'URL par défaut attendue par le frontend
(`http://localhost/leadsup/api.php`) renvoie un 404 tant qu'on n'a rien fait.

Deux façons de corriger ça — au choix.

### Option A — copier (le plus simple)

```bash
mkdir -p /c/xampp/htdocs/leadsup && cp /c/htdocs/leadsup-whatsapp/backend/*.php /c/xampp/htdocs/leadsup/
```

Inconvénient : à refaire après chaque modification du code PHP.

### Option B — Alias Apache (pas de copie)

Ajouter à la fin de `C:\xampp\apache\conf\httpd.conf`, puis redémarrer Apache :

```apache
Alias /leadsup "C:/htdocs/leadsup-whatsapp/backend"
<Directory "C:/htdocs/leadsup-whatsapp/backend">
    Require local
    Options -Indexes
</Directory>
```

`Require local` limite l'accès à la machine ; à élargir sciemment si un autre
poste doit joindre l'API.

### Option C — serveur intégré PHP (développement, sans Apache)

```bash
/c/xampp/php/php.exe -S 127.0.0.1:8899 -t /c/htdocs/leadsup-whatsapp/backend
```

L'URL à saisir dans les paramètres devient alors `http://127.0.0.1:8899/api.php`.

---

## 2. Créer la base

Le schéma est dans [`setup.sql`](setup.sql) : base `leadsup`, une table
`contacts` en `utf8mb4`, clé primaire `id VARCHAR(64)` (l'UUID généré côté
client), colonnes `source` / `status` en ENUM, `created_at` / `updated_at`
gérés par MySQL.

```bash
/c/xampp/mysql/bin/mysql.exe -u root < /c/htdocs/leadsup-whatsapp/backend/setup.sql
```

Ou par phpMyAdmin → *Importer*. Rien à faire de plus : au premier appel,
`ensureSchema()` rejoue le même DDL (`CREATE … IF NOT EXISTS`) tant que
`LEADSUP_AUTO_MIGRATE` vaut `1`. Sur un serveur où l'utilisateur MySQL ne doit
pas pouvoir créer de table, mettre cette variable à `0` et importer le SQL à la
main.

---

## 3. Configuration

Aucun identifiant n'est écrit dans le code : `config.php` lit l'environnement et
retombe sur des valeurs de développement XAMPP.

| Variable | Défaut | Rôle |
|---|---|---|
| `LEADSUP_DB_HOST` | `127.0.0.1` | Hôte MySQL |
| `LEADSUP_DB_PORT` | `3306` | Port MySQL |
| `LEADSUP_DB_NAME` | `leadsup` | Nom de la base |
| `LEADSUP_DB_USER` | `root` | Utilisateur |
| `LEADSUP_DB_PASS` | *(vide)* | Mot de passe |
| `LEADSUP_ALLOWED_ORIGINS` | `http://localhost:3000,http://localhost:5173` | Origines CORS autorisées, séparées par des virgules |
| `LEADSUP_AUTO_MIGRATE` | `1` | `0` désactive la création automatique de la table |

Les défauts ne conviennent qu'en local. **Dès que la base sort de la machine de
développement**, définir au moins `LEADSUP_DB_USER`, `LEADSUP_DB_PASS` et
`LEADSUP_ALLOWED_ORIGINS`.

Sous Apache, dans `C:\xampp\apache\conf\httpd.conf` (puis redémarrer) :

```apache
SetEnv LEADSUP_DB_USER "leadsup_app"
SetEnv LEADSUP_DB_PASS "un-mot-de-passe-solide"
SetEnv LEADSUP_ALLOWED_ORIGINS "http://localhost:3000"
```

Avec le serveur intégré (option C), passer par l'environnement du shell :

```bash
LEADSUP_DB_PASS='un-mot-de-passe-solide' /c/xampp/php/php.exe -S 127.0.0.1:8899 -t backend
```

Ce fichier de configuration n'est pas un fichier de secrets : ne jamais y coller
un mot de passe de production, il est suivi par git.

### CORS

`applyCors()` ne renvoie jamais `*`. Il ne réémet l'origine reçue que si elle
figure dans la liste blanche, et pose toujours `Vary: Origin` pour qu'un cache
intermédiaire ne serve pas la réponse d'une origine à une autre. Une origine
inconnue reçoit la réponse **sans** en-tête CORS : le navigateur bloque, le
serveur n'a rien divulgué.

---

## 4. Contrat de l'API

Un seul point d'entrée, `api.php`, qui distingue les opérations par la méthode
HTTP. C'est ce que consomme [`services/db.ts`](../services/db.ts).

| Méthode | Requête | Réponse |
|---|---|---|
| `GET ?test=1` | — | `{"status":"ok","database":"leadsup","driver":"mysql"}` |
| `GET` | — | Tableau brut de contacts, le plus récent d'abord |
| `POST` | Tableau de contacts (un objet seul est toléré) | `{"ok":true,"saved":2}` |
| `PUT` | `{"id":"c1","status":"interested"}` | `{"ok":true,"updated":1,"id":"c1"}` |
| `DELETE ?id=c1` | — | `{"ok":true,"deleted":1,"id":"c1"}` |
| `OPTIONS` | — | `204`, préflight |
| *autre* | — | `405` |

Exemple d'enregistrement, tel que le frontend l'envoie :

```json
[{ "id": "c1", "name": "Alice", "phone": "+213555000111", "source": "manual", "status": "new" }]
```

Codes d'erreur :

- **400** — corps vide ou JSON invalide.
- **404** — `PUT` visant un `id` absent.
- **422** — `POST` sans `id` ou sans `name` ; `PUT` sans aucun champ modifiable.
- **500** — erreur SQL. Le message rendu reste générique (« Erreur base de
  données. ») ; le détail part dans `error_log`, jamais dans la réponse.
- **503** — connexion impossible (MySQL arrêté, identifiants faux, extension PDO
  absente).

Quelques garanties utiles à connaître côté client :

- `POST` fait un **upsert** (`ON DUPLICATE KEY UPDATE`) dans une transaction :
  soit le lot entier passe, soit rien. Réenvoyer le même lot est sans effet de
  bord.
- `PUT` n'accepte que les colonnes de la liste blanche `CONTACT_COLUMNS`, et
  n'écrit que les champs réellement présents dans le corps.
- `DELETE` est idempotent : supprimer deux fois répond `200` avec
  `"deleted":0` la seconde fois.
- `source` et `status` hors énumération sont ramenés à leur valeur par défaut
  plutôt que rejetés — un contact importé d'une vieille version ne bloque pas
  l'import.
- Toutes les requêtes sont préparées avec `EMULATE_PREPARES => false`, donc
  réellement paramétrées côté serveur.

---

## 5. Vérifier l'installation

[`test-api.php`](test-api.php) est un harnais autonome (aucune dépendance,
PHPUnit non requis) qui exerce l'API par HTTP réel : les 31 vérifications
couvrent le contrat ci-dessus, la politique CORS, l'idempotence du `DELETE`, la
coercition des ENUM et une charge d'injection SQL — stockée comme texte
littéral, la table restant interrogeable.

```bash
/c/xampp/php/php.exe /c/htdocs/leadsup-whatsapp/backend/test-api.php
```

Sans argument, il interroge `http://localhost/leadsup/api.php`. Pour viser une
autre URL — par exemple le serveur intégré de l'option C :

```bash
/c/xampp/php/php.exe /c/htdocs/leadsup-whatsapp/backend/test-api.php http://127.0.0.1:8899/api.php
```

Le harnais crée ses contacts sous le préfixe `test-api-` et les supprime en
sortant : il est sûr à lancer sur une base contenant déjà des données.

Pour une isolation complète — utile si un run interrompu peut laisser des restes —
lancez l'API sur une base dédiée : `LEADSUP_DB_NAME` est lue par `config.php`, et
`autoMigrate` crée la table `contacts` au premier appel.

```bash
LEADSUP_DB_NAME=leadsup_test /c/xampp/php/php.exe -S 127.0.0.1:8899 -t /c/htdocs/leadsup-whatsapp/backend
```

`?test=1` confirme la base réellement utilisée : `{"status":"ok","database":"leadsup_test",…}`.

---

## 6. Brancher le frontend

*Paramètres → Connexion Serveur* → cocher **Utiliser Backend XAMPP (MySQL)**,
saisir l'URL de `api.php`, puis **Tester la connexion** (appelle `?test=1`).

Le choix est mémorisé dans `localStorage`. En mode serveur, `services/db.ts`
écrit d'abord côté serveur puis miroite en IndexedDB ; **si le serveur échoue,
l'écriture est conservée en local** et un avertissement est journalisé dans la
console. Aucune saisie n'est perdue si MySQL tombe, mais il n'y a pas de
resynchronisation automatique au retour : les modifications faites hors ligne
restent locales.

Les campagnes ne sont **pas** exposées par cette API ; elles restent en
IndexedDB, y compris en mode serveur.

---

## Organisation du code

| Fichier | Rôle |
|---|---|
| `api.php` | Routage HTTP, validation d'entrée, codes de réponse |
| `config.php` | Lecture de l'environnement, valeurs par défaut |
| `db.php` | Connexion PDO, `ensureSchema()` |
| `contacts-repository.php` | Requêtes SQL, liste blanche de colonnes, normalisation |
| `http.php` | CORS, envoi JSON, lecture du corps de requête |
| `setup.sql` | Schéma de référence |
| `test-api.php` | Tests d'intégration HTTP |
