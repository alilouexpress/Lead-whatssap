<?php

declare(strict_types=1);

/**
 * LeadsUp — tests d'intégration de l'API contacts.
 *
 * Vérifie le contrat HTTP consommé par services/db.ts contre un serveur réel.
 * PHPUnit n'étant pas installé, ce script est un harnais autonome.
 *
 * Usage :
 *   php backend/test-api.php                                  (http://localhost/leadsup/api.php)
 *   php backend/test-api.php http://127.0.0.1:8899/api.php
 *
 * Sortie : une ligne par cas, puis un résumé. Code de sortie 1 si un cas échoue.
 *
 * Les contacts créés utilisent le préfixe d'id TEST_ID_PREFIX et sont
 * supprimés en fin de course : aucune donnée réelle n'est touchée.
 */

const DEFAULT_BASE_URL = 'http://localhost/leadsup/api.php';
const TEST_ID_PREFIX = 'test-api-';
const ALLOWED_ORIGIN = 'http://localhost:3000';
const BLOCKED_ORIGIN = 'http://evil.example';

// ─── Harnais ─────────────────────────────────────────────────────────────────

/** @var array{passed: int, failed: int, failures: string[]} $results */
$results = ['passed' => 0, 'failed' => 0, 'failures' => []];

/**
 * Enregistre le résultat d'une assertion.
 *
 * @param mixed $expected
 * @param mixed $actual
 */
function check(string $label, $expected, $actual): void
{
    global $results;

    if ($expected === $actual) {
        $results['passed']++;
        echo "  PASS  {$label}\n";

        return;
    }

    $results['failed']++;
    $detail = sprintf(
        '%s — attendu %s, obtenu %s',
        $label,
        json_encode($expected, JSON_UNESCAPED_UNICODE),
        json_encode($actual, JSON_UNESCAPED_UNICODE)
    );
    $results['failures'][] = $detail;
    echo "  FAIL  {$detail}\n";
}

/** Assertion booléenne pour les cas non triviaux. */
function checkTrue(string $label, bool $condition): void
{
    check($label, true, $condition);
}

// ─── Client HTTP ─────────────────────────────────────────────────────────────

/**
 * Exécute une requête HTTP et renvoie statut, corps décodé et en-têtes.
 *
 * @param array<string, string> $extraHeaders
 *
 * @return array{status: int, body: mixed, raw: string, headers: array<string, string>}
 */
function request(string $method, string $url, ?string $payload = null, array $extraHeaders = []): array
{
    $headers = ['Content-Type: application/json'];
    foreach ($extraHeaders as $name => $value) {
        $headers[] = $name . ': ' . $value;
    }

    $handle = curl_init($url);
    curl_setopt_array($handle, [
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER         => true,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_TIMEOUT        => 15,
    ]);

    if ($payload !== null) {
        curl_setopt($handle, CURLOPT_POSTFIELDS, $payload);
    }

    $response = curl_exec($handle);
    if ($response === false) {
        $error = curl_error($handle);
        curl_close($handle);
        fwrite(STDERR, "Requête {$method} {$url} impossible : {$error}\n");
        exit(1);
    }

    $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    $headerSize = (int) curl_getinfo($handle, CURLINFO_HEADER_SIZE);
    curl_close($handle);

    $rawHeaders = substr((string) $response, 0, $headerSize);
    $rawBody = substr((string) $response, $headerSize);

    return [
        'status'  => $status,
        'body'    => json_decode($rawBody, true),
        'raw'     => $rawBody,
        'headers' => parseHeaders($rawHeaders),
    ];
}

/**
 * Découpe les en-têtes bruts en tableau à clés minuscules.
 *
 * @return array<string, string>
 */
function parseHeaders(string $rawHeaders): array
{
    $headers = [];

    foreach (explode("\r\n", $rawHeaders) as $line) {
        if (strpos($line, ':') === false) {
            continue;
        }
        [$name, $value] = explode(':', $line, 2);
        $headers[strtolower(trim($name))] = trim($value);
    }

    return $headers;
}

// ─── Fixtures ────────────────────────────────────────────────────────────────

/**
 * Deux contacts synthétiques, accents inclus pour valider l'UTF-8.
 *
 * @return array<int, array<string, mixed>>
 */
function fixtureContacts(): array
{
    return [
        [
            'id'       => TEST_ID_PREFIX . '1',
            'name'     => 'Cabinet Dentaire Tébessa',
            'phone'    => '+213555000111',
            'address'  => '12 rue Émile Zola',
            'category' => 'Santé',
            'source'   => 'ai-search',
            'status'   => 'new',
        ],
        [
            'id'     => TEST_ID_PREFIX . '2',
            'name'   => 'Agence Démo',
            'phone'  => '+213555000222',
            'source' => 'manual',
            'status' => 'contacted',
        ],
    ];
}

/**
 * Retrouve un contact par id dans une liste renvoyée par l'API.
 *
 * @param mixed $list
 *
 * @return array<string, mixed>|null
 */
function findById($list, string $id): ?array
{
    if (!is_array($list)) {
        return null;
    }

    foreach ($list as $item) {
        if (is_array($item) && ($item['id'] ?? null) === $id) {
            return $item;
        }
    }

    return null;
}

// ─── Cas de test ─────────────────────────────────────────────────────────────

function testHealthCheck(string $baseUrl): void
{
    $response = request('GET', $baseUrl . '?test=1');

    check('health check renvoie 200', 200, $response['status']);
    check('health check renvoie status ok', 'ok', $response['body']['status'] ?? null);
}

function testGetReturnsBareArray(string $baseUrl): void
{
    $response = request('GET', $baseUrl);
    $body = $response['body'];

    check('GET renvoie 200', 200, $response['status']);
    // services/db.ts fait `return res.json()` : une enveloppe casserait le front.
    // Cas vide traité à part : range(0, -1) vaut [0, -1] en PHP, pas [].
    $isBareList = is_array($body)
        && ($body === [] || array_keys($body) === range(0, count($body) - 1));
    checkTrue('GET renvoie un tableau JSON brut', $isBareList);
}

function testBulkInsert(string $baseUrl): void
{
    $response = request('POST', $baseUrl, json_encode(fixtureContacts(), JSON_UNESCAPED_UNICODE));

    check('POST en masse renvoie 200', 200, $response['status']);
    check('POST confirme 2 enregistrements', 2, $response['body']['saved'] ?? null);
}

function testAccentsSurviveRoundTrip(string $baseUrl): void
{
    $stored = findById(request('GET', $baseUrl)['body'], TEST_ID_PREFIX . '1');

    check('accents préservés dans le nom', 'Cabinet Dentaire Tébessa', $stored['name'] ?? null);
    check('accents préservés dans l\'adresse', '12 rue Émile Zola', $stored['address'] ?? null);
    check('champ optionnel absent omis', false, array_key_exists('notes', $stored ?? []));
}

function testUpdateExistingContact(string $baseUrl): void
{
    $payload = json_encode(['id' => TEST_ID_PREFIX . '1', 'status' => 'interested']);
    $response = request('PUT', $baseUrl, (string) $payload);

    check('PUT sur contact existant renvoie 200', 200, $response['status']);

    $stored = findById(request('GET', $baseUrl)['body'], TEST_ID_PREFIX . '1');
    check('PUT a bien écrit le nouveau statut', 'interested', $stored['status'] ?? null);
}

function testUpdateMissingContactFails(string $baseUrl): void
{
    $payload = json_encode(['id' => TEST_ID_PREFIX . 'does-not-exist', 'status' => 'contacted']);
    $response = request('PUT', $baseUrl, (string) $payload);

    // Un "ok" ici masquerait une désynchronisation client/serveur.
    check('PUT sur id inconnu renvoie 404', 404, $response['status']);
    check('PUT sur id inconnu renvoie ok=false', false, $response['body']['ok'] ?? null);
}

function testUpdateWithoutFieldsFails(string $baseUrl): void
{
    $payload = json_encode(['id' => TEST_ID_PREFIX . '1']);
    $response = request('PUT', $baseUrl, (string) $payload);

    check('PUT sans champ modifiable renvoie 422', 422, $response['status']);
}

function testInvalidEnumsAreCoerced(string $baseUrl): void
{
    $payload = json_encode([[
        'id'     => TEST_ID_PREFIX . '3',
        'name'   => 'Statut Invalide',
        'phone'  => '+213555000333',
        'source' => 'not-a-source',
        'status' => 'HACKED',
    ]]);
    request('POST', $baseUrl, (string) $payload);

    $stored = findById(request('GET', $baseUrl)['body'], TEST_ID_PREFIX . '3');
    check('statut inconnu ramené à new', 'new', $stored['status'] ?? null);
    check('source inconnue ramenée à manual', 'manual', $stored['source'] ?? null);
}

function testMissingRequiredFieldsRejected(string $baseUrl): void
{
    $noName = request('POST', $baseUrl, (string) json_encode([['id' => TEST_ID_PREFIX . '4']]));
    check('POST sans name renvoie 422', 422, $noName['status']);

    $noId = request('POST', $baseUrl, (string) json_encode([['name' => 'Sans Id']]));
    check('POST sans id renvoie 422', 422, $noId['status']);
}

function testMalformedBodiesRejected(string $baseUrl): void
{
    $invalidJson = request('POST', $baseUrl, '{not json');
    check('POST avec JSON invalide renvoie 400', 400, $invalidJson['status']);

    $emptyBody = request('POST', $baseUrl, '');
    check('POST avec corps vide renvoie 400', 400, $emptyBody['status']);
}

function testSqlInjectionIsStoredLiterally(string $baseUrl): void
{
    $payload = json_encode([[
        'id'    => TEST_ID_PREFIX . '5',
        'name'  => 'Robert"); DROP TABLE contacts;--',
        'phone' => '+213555000555',
    ]]);
    request('POST', $baseUrl, (string) $payload);

    $list = request('GET', $baseUrl)['body'];
    $stored = findById($list, TEST_ID_PREFIX . '5');

    check('charge SQL stockée comme texte littéral', 'Robert"); DROP TABLE contacts;--', $stored['name'] ?? null);
    // Si la table avait été supprimée, le GET renverrait une erreur, pas un tableau.
    checkTrue('table toujours interrogeable après la charge', is_array($list) && count($list) >= 1);
}

function testDeleteBehaviour(string $baseUrl): void
{
    $deleted = request('DELETE', $baseUrl . '?id=' . urlencode(TEST_ID_PREFIX . '5'));
    check('DELETE renvoie 200', 200, $deleted['status']);
    check('DELETE confirme la suppression', true, $deleted['body']['deleted'] ?? null);

    $again = request('DELETE', $baseUrl . '?id=' . urlencode(TEST_ID_PREFIX . '5'));
    check('DELETE répété reste 200 (idempotent)', 200, $again['status']);
    check('DELETE répété signale deleted=false', false, $again['body']['deleted'] ?? null);

    $noId = request('DELETE', $baseUrl);
    check('DELETE sans id renvoie 422', 422, $noId['status']);
}

function testUnsupportedMethodRejected(string $baseUrl): void
{
    $response = request('PATCH', $baseUrl, '{}');
    check('PATCH renvoie 405', 405, $response['status']);
}

function testCorsPolicy(string $baseUrl): void
{
    $preflight = request('OPTIONS', $baseUrl, null, ['Origin' => ALLOWED_ORIGIN]);
    check('préflight OPTIONS renvoie 204', 204, $preflight['status']);
    check(
        'origine autorisée renvoyée à l\'identique',
        ALLOWED_ORIGIN,
        $preflight['headers']['access-control-allow-origin'] ?? null
    );

    $blocked = request('GET', $baseUrl, null, ['Origin' => BLOCKED_ORIGIN]);
    checkTrue(
        'origine non autorisée : aucun en-tête CORS',
        !isset($blocked['headers']['access-control-allow-origin'])
    );
}

/** Supprime tous les contacts créés par ce script. */
function cleanUp(string $baseUrl): void
{
    $list = request('GET', $baseUrl)['body'];
    if (!is_array($list)) {
        return;
    }

    $removed = 0;
    foreach ($list as $contact) {
        $id = is_array($contact) ? (string) ($contact['id'] ?? '') : '';
        if ($id !== '' && strpos($id, TEST_ID_PREFIX) === 0) {
            request('DELETE', $baseUrl . '?id=' . urlencode($id));
            $removed++;
        }
    }

    echo "\nNettoyage : {$removed} contact(s) de test supprimé(s).\n";
}

// ─── Exécution ───────────────────────────────────────────────────────────────

if (!function_exists('curl_init')) {
    fwrite(STDERR, "L'extension cURL de PHP est requise pour ce script.\n");
    exit(1);
}

$baseUrl = rtrim($argv[1] ?? DEFAULT_BASE_URL, '/');

echo "LeadsUp — tests d'intégration API\n";
echo "Cible : {$baseUrl}\n\n";

$suite = [
    'Health check'            => 'testHealthCheck',
    'Lecture (tableau brut)'  => 'testGetReturnsBareArray',
    'Insertion en masse'      => 'testBulkInsert',
    'UTF-8 aller-retour'      => 'testAccentsSurviveRoundTrip',
    'Mise à jour existante'   => 'testUpdateExistingContact',
    'Mise à jour id inconnu'  => 'testUpdateMissingContactFails',
    'Mise à jour sans champ'  => 'testUpdateWithoutFieldsFails',
    'Coercition des enums'    => 'testInvalidEnumsAreCoerced',
    'Champs requis manquants' => 'testMissingRequiredFieldsRejected',
    'Corps malformés'         => 'testMalformedBodiesRejected',
    'Injection SQL'           => 'testSqlInjectionIsStoredLiterally',
    'Suppression'             => 'testDeleteBehaviour',
    'Méthode non supportée'   => 'testUnsupportedMethodRejected',
    'Politique CORS'          => 'testCorsPolicy',
];

foreach ($suite as $title => $callback) {
    echo "{$title}\n";
    $callback($baseUrl);
    echo "\n";
}

cleanUp($baseUrl);

echo "\n────────────────────────────────────────\n";
echo "Réussis : {$results['passed']}   Échoués : {$results['failed']}\n";

if ($results['failed'] > 0) {
    echo "\nÉchecs :\n";
    foreach ($results['failures'] as $failure) {
        echo "  - {$failure}\n";
    }
    exit(1);
}

echo "Toutes les vérifications sont passées.\n";
exit(0);
