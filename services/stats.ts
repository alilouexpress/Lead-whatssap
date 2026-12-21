import { Contact, ContactStatus } from '../types';

/**
 * Statistiques du tableau de bord dérivées uniquement des données réelles.
 * Aucune valeur n'est inventée : quand rien n'a été envoyé, le taux de
 * réussite vaut '—' plutôt qu'un « 100% » trompeur.
 */
export interface DashboardStats {
  totalContacts: number;
  messagesSent: number;
  /** Pourcentage formaté ('43%'), ou '—' si aucun message envoyé. */
  successRate: string;
  /** Durée formatée : '0m', '3m', '1h', '1h 15m'. */
  timeSaved: string;
}

/** Temps de saisie manuelle économisé par message, en secondes. */
export const SECONDS_SAVED_PER_MESSAGE = 45;

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** Placeholder affiché quand une métrique n'a pas encore de valeur mesurable. */
const NO_VALUE = '—';

/** Statuts impliquant qu'un message a été envoyé au contact. */
const MESSAGED_STATUSES: readonly ContactStatus[] = ['contacted', 'interested', 'converted'];

/** Statuts comptés comme une réponse positive. */
const POSITIVE_STATUSES: readonly ContactStatus[] = ['interested', 'converted'];

const countByStatus = (contacts: Contact[], statuses: readonly ContactStatus[]): number =>
  contacts.filter(contact => contact.status !== undefined && statuses.includes(contact.status)).length;

/** Formate une durée en secondes vers '0m' / '3m' / '1h' / '1h 15m'. */
const formatDuration = (totalSeconds: number): string => {
  const totalMinutes = Math.round(totalSeconds / SECONDS_PER_MINUTE);

  if (totalMinutes < MINUTES_PER_HOUR) {
    return `${totalMinutes}m`;
  }

  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;

  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
};

/**
 * Calcule les indicateurs du tableau de bord. Fonction pure : le tableau
 * reçu n'est jamais modifié.
 */
export function computeDashboardStats(contacts: Contact[]): DashboardStats {
  const messagesSent = countByStatus(contacts, MESSAGED_STATUSES);
  const positiveReplies = countByStatus(contacts, POSITIVE_STATUSES);

  return {
    totalContacts: contacts.length,
    messagesSent,
    successRate:
      messagesSent === 0 ? NO_VALUE : `${Math.round((positiveReplies / messagesSent) * 100)}%`,
    timeSaved: formatDuration(messagesSent * SECONDS_SAVED_PER_MESSAGE),
  };
}
