<?php

declare(strict_types=1);

/**
 * LeadsUp — configuration du backend PHP/MySQL.
 *
 * Aucun identifiant n'est codé en dur pour la production : chaque valeur est
 * lue depuis l'environnement, avec un repli sur les valeurs XAMPP par défaut
 * (root / mot de passe vide) pour le développement local uniquement.
 *
 * Pour définir les variables sous XAMPP, ajoutez-les dans
 * C:\xampp\apache\conf\httpd.conf :
 *   SetEnv LEADSUP_DB_PASS "votre_mot_de_passe"
 */

const LEADSUP_DEFAULT_ORIGINS = 'http://localhost:3000,http://localhost:5173';

/**
 * Lit une variable d'environnement avec valeur de repli.
 */
function leadsupEnv(string $key, string $fallback): string
{
    $value = getenv($key);
    if ($value === false || $value === '') {
        return $fallback;
    }

    return $value;
}

return [
    'host'     => leadsupEnv('LEADSUP_DB_HOST', '127.0.0.1'),
    'port'     => leadsupEnv('LEADSUP_DB_PORT', '3306'),
    'database' => leadsupEnv('LEADSUP_DB_NAME', 'leadsup'),
    'user'     => leadsupEnv('LEADSUP_DB_USER', 'root'),
    'password' => leadsupEnv('LEADSUP_DB_PASS', ''),
    'charset'  => 'utf8mb4',

    // Origines autorisées pour CORS (le front Vite tourne sur le port 3000).
    'allowedOrigins' => array_values(array_filter(array_map(
        'trim',
        explode(',', leadsupEnv('LEADSUP_ALLOWED_ORIGINS', LEADSUP_DEFAULT_ORIGINS))
    ))),

    // Crée la table `contacts` automatiquement si elle est absente.
    'autoMigrate' => leadsupEnv('LEADSUP_AUTO_MIGRATE', '1') === '1',
];
