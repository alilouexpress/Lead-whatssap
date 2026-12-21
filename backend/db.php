<?php

declare(strict_types=1);

/**
 * LeadsUp — connexion PDO et création automatique du schéma.
 */

/**
 * Ouvre une connexion PDO configurée en mode exceptions.
 *
 * @param array<string, mixed> $config
 *
 * @throws PDOException si la connexion échoue
 */
function connectDatabase(array $config): PDO
{
    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=%s',
        $config['host'],
        $config['port'],
        $config['database'],
        $config['charset']
    );

    return new PDO($dsn, $config['user'], $config['password'], [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);
}

/**
 * Crée la table `contacts` si elle n'existe pas encore.
 * Le DDL est identique à backend/setup.sql.
 */
function ensureSchema(PDO $pdo): void
{
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS `contacts` (
            `id`         VARCHAR(64)  NOT NULL,
            `name`       VARCHAR(255) NOT NULL,
            `phone`      VARCHAR(32)  NOT NULL DEFAULT \'\',
            `address`    VARCHAR(512) DEFAULT NULL,
            `category`   VARCHAR(128) DEFAULT NULL,
            `notes`      TEXT         DEFAULT NULL,
            `source`     ENUM(\'manual\', \'ai-search\') NOT NULL DEFAULT \'manual\',
            `status`     ENUM(\'new\', \'contacted\', \'interested\', \'converted\', \'do_not_contact\')
                         NOT NULL DEFAULT \'new\',
            `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                         ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (`id`),
            KEY `idx_contacts_status`   (`status`),
            KEY `idx_contacts_category` (`category`),
            KEY `idx_contacts_phone`    (`phone`),
            KEY `idx_contacts_created`  (`created_at`)
        ) ENGINE = InnoDB
          DEFAULT CHARSET = utf8mb4
          COLLATE = utf8mb4_unicode_ci'
    );
}
