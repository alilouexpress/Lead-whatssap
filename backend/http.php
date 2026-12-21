<?php

declare(strict_types=1);

/**
 * LeadsUp — utilitaires HTTP (CORS, réponses JSON, lecture du corps).
 */

/**
 * Applique les en-têtes CORS. L'origine n'est renvoyée que si elle figure
 * dans la liste blanche : on ne renvoie jamais `*` en aveugle.
 *
 * @param string[] $allowedOrigins
 */
function applyCors(array $allowedOrigins): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';

    header('Vary: Origin');

    if ($origin !== '' && in_array($origin, $allowedOrigins, true)) {
        header('Access-Control-Allow-Origin: ' . $origin);
    }

    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Max-Age: 86400');
}

/**
 * Envoie une réponse JSON et termine la requête.
 *
 * @param mixed $payload
 */
function sendJson($payload, int $statusCode = 200): void
{
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/**
 * Envoie une erreur JSON normalisée et termine la requête.
 */
function sendError(string $message, int $statusCode = 400): void
{
    sendJson(['ok' => false, 'error' => $message], $statusCode);
}

/**
 * Indique si un tableau décodé est une liste (clés 0..n-1).
 * Remplace array_is_list(), absent avant PHP 8.1 (XAMPP livre 8.0).
 *
 * @param array<mixed> $value
 */
function isJsonList(array $value): bool
{
    if ($value === []) {
        return true;
    }

    return array_keys($value) === range(0, count($value) - 1);
}

/**
 * Décode le corps JSON de la requête.
 *
 * @return array<mixed>
 */
function readJsonBody(): array
{
    $raw = file_get_contents('php://input');

    if ($raw === false || trim($raw) === '') {
        sendError('Corps de requête vide. JSON attendu.', 400);
    }

    $decoded = json_decode((string) $raw, true);

    if (!is_array($decoded)) {
        sendError('JSON invalide.', 400);
    }

    return $decoded;
}
