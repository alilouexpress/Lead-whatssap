<?php

declare(strict_types=1);

/**
 * LeadsUp — API REST contacts (XAMPP / PHP + MySQL).
 *
 * Contrat consommé par services/db.ts :
 *   GET    api.php?test=1   → {"status":"ok"}
 *   GET    api.php          → [Contact, ...]           (tableau JSON brut)
 *   POST   api.php          → body : [Contact, ...]    (upsert en masse)
 *   PUT    api.php          → body : {id, ...champs}   (mise à jour partielle)
 *   DELETE api.php?id=<id>  → suppression
 *
 * Installation : voir backend/README.md
 */

require __DIR__ . '/http.php';
require __DIR__ . '/db.php';
require __DIR__ . '/contacts-repository.php';

/**
 * GET → renvoie le tableau brut des contacts (services/db.ts fait res.json()).
 */
function handleGet(PDO $pdo): void
{
    sendJson(listContacts($pdo));
}

/**
 * POST → upsert d'un tableau de contacts.
 */
function handlePost(PDO $pdo): void
{
    $body = readJsonBody();

    // Tolère un objet unique aussi bien qu'un tableau.
    $rawContacts = isJsonList($body) ? $body : [$body];

    $normalized = [];
    foreach ($rawContacts as $raw) {
        if (!is_array($raw)) {
            sendError('Chaque contact doit être un objet JSON.', 400);
        }

        try {
            $normalized[] = normalizeContact($raw);
        } catch (InvalidArgumentException $error) {
            sendError($error->getMessage(), 422);
        }
    }

    $count = upsertContacts($pdo, $normalized);

    sendJson(['ok' => true, 'saved' => $count]);
}

/**
 * PUT → mise à jour partielle d'un contact identifié par son id.
 */
function handlePut(PDO $pdo): void
{
    $body = readJsonBody();

    $id = isset($body['id']) && is_scalar($body['id']) ? trim((string) $body['id']) : '';
    if ($id === '') {
        sendError('Champ "id" requis.', 422);
    }

    // Ne pas répondre "ok" pour un id inexistant : le client doit le savoir.
    if (!contactExists($pdo, $id)) {
        sendError('Contact introuvable : ' . $id, 404);
    }

    if (!updateContactFields($pdo, $id, $body)) {
        sendError('Aucun champ modifiable fourni.', 422);
    }

    sendJson(['ok' => true, 'id' => $id]);
}

/**
 * DELETE → suppression par ?id=
 */
function handleDelete(PDO $pdo): void
{
    $id = isset($_GET['id']) ? trim((string) $_GET['id']) : '';
    if ($id === '') {
        sendError('Paramètre "id" requis.', 422);
    }

    $deleted = deleteContactById($pdo, $id);

    // Suppression idempotente : un id déjà absent n'est pas une erreur client.
    sendJson(['ok' => true, 'deleted' => $deleted, 'id' => $id]);
}

// ─── Bootstrap ───────────────────────────────────────────────────────────────

/** @var array<string, mixed> $config */
$config = require __DIR__ . '/config.php';

applyCors($config['allowedOrigins']);

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

// Pré-vol CORS : le navigateur l'envoie avant tout POST/PUT/DELETE JSON.
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

try {
    $pdo = connectDatabase($config);
    if ($config['autoMigrate']) {
        ensureSchema($pdo);
    }
} catch (PDOException $error) {
    error_log('LeadsUp DB error: ' . $error->getMessage());

    // Le test de connexion attend un JSON exploitable, pas une page d'erreur.
    sendJson([
        'status' => 'error',
        'ok'     => false,
        'error'  => 'Connexion MySQL impossible. Vérifiez que MySQL est démarré '
                    . 'et que la base "' . $config['database'] . '" existe.',
    ], 503);
}

// Health check (?test=1) — attendu par dbService.testConnection().
if (isset($_GET['test'])) {
    sendJson([
        'status'   => 'ok',
        'database' => $config['database'],
        'driver'   => 'mysql',
    ]);
}

try {
    switch ($method) {
        case 'GET':
            handleGet($pdo);
            break;
        case 'POST':
            handlePost($pdo);
            break;
        case 'PUT':
            handlePut($pdo);
            break;
        case 'DELETE':
            handleDelete($pdo);
            break;
        default:
            sendError('Méthode ' . $method . ' non supportée.', 405);
    }
} catch (PDOException $error) {
    error_log('LeadsUp SQL error: ' . $error->getMessage());
    sendError('Erreur base de données.', 500);
}
