<?php

declare(strict_types=1);

/**
 * LeadsUp — accès aux données `contacts`.
 *
 * Toutes les requêtes utilisent des requêtes préparées. Les noms de colonnes
 * proviennent exclusivement de la liste blanche CONTACT_COLUMNS : aucune
 * donnée client n'est jamais concaténée dans du SQL.
 */

const CONTACT_COLUMNS = ['name', 'phone', 'address', 'category', 'notes', 'source', 'status'];
const CONTACT_SOURCES = ['manual', 'ai-search'];
const CONTACT_STATUSES = ['new', 'contacted', 'interested', 'converted', 'do_not_contact'];

const MAX_ID_LENGTH = 64;
const MAX_NAME_LENGTH = 255;
const MAX_PHONE_LENGTH = 32;
const MAX_ADDRESS_LENGTH = 512;
const MAX_CATEGORY_LENGTH = 128;
const MAX_NOTES_LENGTH = 65535;

/**
 * Tronque une chaîne en respectant l'UTF-8, ou renvoie null si vide.
 *
 * @param mixed $value
 */
function optionalText($value, int $maxLength): ?string
{
    if (!is_scalar($value)) {
        return null;
    }

    $text = trim((string) $value);

    return $text === '' ? null : mb_substr($text, 0, $maxLength);
}

/**
 * Valide et normalise un contact reçu du client.
 *
 * @param array<string, mixed> $raw
 *
 * @return array<string, mixed>
 *
 * @throws InvalidArgumentException si l'id ou le nom est absent
 */
function normalizeContact(array $raw): array
{
    $id = isset($raw['id']) && is_scalar($raw['id']) ? trim((string) $raw['id']) : '';
    if ($id === '') {
        throw new InvalidArgumentException('Champ "id" requis pour chaque contact.');
    }

    $name = isset($raw['name']) && is_scalar($raw['name']) ? trim((string) $raw['name']) : '';
    if ($name === '') {
        throw new InvalidArgumentException('Champ "name" requis pour le contact ' . $id . '.');
    }

    $rawSource = $raw['source'] ?? null;
    $source = is_string($rawSource) && in_array($rawSource, CONTACT_SOURCES, true)
        ? $rawSource
        : 'manual';

    $rawStatus = $raw['status'] ?? null;
    $status = is_string($rawStatus) && in_array($rawStatus, CONTACT_STATUSES, true)
        ? $rawStatus
        : 'new';

    return [
        'id'       => mb_substr($id, 0, MAX_ID_LENGTH),
        'name'     => mb_substr($name, 0, MAX_NAME_LENGTH),
        'phone'    => optionalText($raw['phone'] ?? null, MAX_PHONE_LENGTH) ?? '',
        'address'  => optionalText($raw['address'] ?? null, MAX_ADDRESS_LENGTH),
        'category' => optionalText($raw['category'] ?? null, MAX_CATEGORY_LENGTH),
        'notes'    => optionalText($raw['notes'] ?? null, MAX_NOTES_LENGTH),
        'source'   => $source,
        'status'   => $status,
    ];
}

/**
 * Convertit une ligne SQL en objet `Contact` du front (champs vides omis).
 *
 * @param array<string, mixed> $row
 *
 * @return array<string, mixed>
 */
function hydrateContact(array $row): array
{
    $contact = [
        'id'     => (string) $row['id'],
        'name'   => (string) $row['name'],
        'phone'  => (string) $row['phone'],
        'source' => (string) $row['source'],
        'status' => (string) $row['status'],
    ];

    foreach (['address', 'category', 'notes'] as $optional) {
        if (isset($row[$optional]) && $row[$optional] !== '') {
            $contact[$optional] = (string) $row[$optional];
        }
    }

    return $contact;
}

/**
 * Renvoie tous les contacts, les plus récents d'abord.
 *
 * @return array<int, array<string, mixed>>
 */
function listContacts(PDO $pdo): array
{
    $sql = 'SELECT id, name, phone, address, category, notes, source, status
            FROM contacts
            ORDER BY created_at DESC, name ASC';

    $rows = $pdo->query($sql)->fetchAll();

    return array_map('hydrateContact', $rows ?: []);
}

/**
 * Insère ou met à jour une liste de contacts dans une seule transaction.
 *
 * @param array<int, array<string, mixed>> $contacts contacts déjà normalisés
 *
 * @return int nombre de contacts traités
 */
function upsertContacts(PDO $pdo, array $contacts): int
{
    if ($contacts === []) {
        return 0;
    }

    // VALUES() est la syntaxe compatible MySQL 5.7+ et MariaDB (XAMPP).
    $sql = 'INSERT INTO contacts (id, name, phone, address, category, notes, source, status)
            VALUES (:id, :name, :phone, :address, :category, :notes, :source, :status)
            ON DUPLICATE KEY UPDATE
                name     = VALUES(name),
                phone    = VALUES(phone),
                address  = VALUES(address),
                category = VALUES(category),
                notes    = VALUES(notes),
                source   = VALUES(source),
                status   = VALUES(status)';

    $statement = $pdo->prepare($sql);

    $pdo->beginTransaction();
    try {
        foreach ($contacts as $contact) {
            $statement->execute($contact);
        }
        $pdo->commit();
    } catch (Throwable $error) {
        $pdo->rollBack();
        throw $error;
    }

    return count($contacts);
}

/**
 * Normalise la valeur d'une colonne pour une mise à jour partielle.
 *
 * @param mixed $value
 */
function normalizeColumnValue(string $column, $value): ?string
{
    switch ($column) {
        case 'name':
            return optionalText($value, MAX_NAME_LENGTH) ?? '';
        case 'phone':
            return optionalText($value, MAX_PHONE_LENGTH) ?? '';
        case 'address':
            return optionalText($value, MAX_ADDRESS_LENGTH);
        case 'category':
            return optionalText($value, MAX_CATEGORY_LENGTH);
        case 'notes':
            return optionalText($value, MAX_NOTES_LENGTH);
        case 'source':
            return in_array($value, CONTACT_SOURCES, true) ? (string) $value : 'manual';
        case 'status':
            return in_array($value, CONTACT_STATUSES, true) ? (string) $value : 'new';
        default:
            return null;
    }
}

/**
 * Met à jour partiellement un contact. Seules les colonnes de la liste
 * blanche présentes dans $fields sont écrites.
 *
 * @param array<string, mixed> $fields
 *
 * @return bool false si aucun champ exploitable n'a été fourni
 */
function updateContactFields(PDO $pdo, string $id, array $fields): bool
{
    $assignments = [];
    $params = ['id' => $id];

    foreach (CONTACT_COLUMNS as $column) {
        if (!array_key_exists($column, $fields)) {
            continue;
        }

        $assignments[] = sprintf('`%s` = :%s', $column, $column);
        $params[$column] = normalizeColumnValue($column, $fields[$column]);
    }

    if ($assignments === []) {
        return false;
    }

    $sql = 'UPDATE contacts SET ' . implode(', ', $assignments) . ' WHERE id = :id';
    $pdo->prepare($sql)->execute($params);

    return true;
}

/**
 * Indique si un contact existe déjà.
 */
function contactExists(PDO $pdo, string $id): bool
{
    $statement = $pdo->prepare('SELECT 1 FROM contacts WHERE id = :id LIMIT 1');
    $statement->execute(['id' => $id]);

    return $statement->fetchColumn() !== false;
}

/**
 * Supprime un contact. Renvoie false si aucune ligne ne correspondait.
 */
function deleteContactById(PDO $pdo, string $id): bool
{
    $statement = $pdo->prepare('DELETE FROM contacts WHERE id = :id');
    $statement->execute(['id' => $id]);

    return $statement->rowCount() > 0;
}
