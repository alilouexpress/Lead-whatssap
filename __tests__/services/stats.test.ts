import { describe, it, expect } from 'vitest';
import { computeDashboardStats, SECONDS_SAVED_PER_MESSAGE } from '../../services/stats';
import { Contact, ContactStatus } from '../../types';

/** Fabrique un contact synthétique minimal. */
const makeContact = (id: string, status?: ContactStatus): Contact => ({
  id,
  name: `Lead ${id}`,
  phone: `+21355500${id.padStart(4, '0')}`,
  source: 'manual',
  ...(status ? { status } : {}),
});

/** Fabrique n contacts partageant le même statut. */
const makeContacts = (count: number, status?: ContactStatus): Contact[] =>
  Array.from({ length: count }, (_, i) => makeContact(String(i + 1), status));

describe('computeDashboardStats', () => {
  it('returns neutral values for an empty contact list', () => {
    // Arrange
    const contacts: Contact[] = [];

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(stats).toEqual({
      totalContacts: 0,
      messagesSent: 0,
      successRate: '—',
      timeSaved: '0m',
    });
  });

  it('counts every contact in totalContacts regardless of status', () => {
    // Arrange
    const contacts = [
      makeContact('1', 'new'),
      makeContact('2', 'contacted'),
      makeContact('3', 'do_not_contact'),
      makeContact('4'),
    ];

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(stats.totalContacts).toBe(4);
  });

  it('counts contacted, interested and converted as messages sent', () => {
    // Arrange
    const contacts = [
      makeContact('1', 'contacted'),
      makeContact('2', 'interested'),
      makeContact('3', 'converted'),
    ];

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(stats.messagesSent).toBe(3);
  });

  it('excludes new and do_not_contact from messages sent', () => {
    // Arrange
    const contacts = [makeContact('1', 'new'), makeContact('2', 'do_not_contact')];

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(stats.messagesSent).toBe(0);
  });

  it('treats a contact without a status as not yet messaged', () => {
    // Arrange
    const contacts = [makeContact('1'), makeContact('2')];

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(stats.messagesSent).toBe(0);
    expect(stats.totalContacts).toBe(2);
  });

  it('computes the success rate from interested and converted replies only', () => {
    // Arrange — 4 messages sent, 2 of which turned positive
    const contacts = [
      makeContact('1', 'contacted'),
      makeContact('2', 'contacted'),
      makeContact('3', 'interested'),
      makeContact('4', 'converted'),
    ];

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(stats.successRate).toBe('50%');
  });

  it('rounds the success rate to a whole percentage', () => {
    // Arrange — 3 positives out of 7 messages = 42.857…%
    const contacts = [
      ...makeContacts(4, 'contacted'),
      makeContact('5', 'interested'),
      makeContact('6', 'interested'),
      makeContact('7', 'converted'),
    ];

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(stats.successRate).toBe('43%');
  });

  it('returns a dash instead of a fabricated rate when nothing has been sent', () => {
    // Arrange
    const contacts = makeContacts(5, 'new');

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(stats.successRate).toBe('—');
  });

  it('formats time saved in minutes when under one hour', () => {
    // Arrange — 4 messages x 45 s = 180 s = 3 min
    const contacts = makeContacts(4, 'contacted');

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(SECONDS_SAVED_PER_MESSAGE).toBe(45);
    expect(stats.timeSaved).toBe('3m');
  });

  it('formats time saved in whole hours when the remainder is zero', () => {
    // Arrange — 80 messages x 45 s = 3600 s = 1 h exactly
    const contacts = makeContacts(80, 'contacted');

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(stats.timeSaved).toBe('1h');
  });

  it('formats time saved as hours and minutes past the hour', () => {
    // Arrange — 100 messages x 45 s = 4500 s = 1 h 15 min
    const contacts = makeContacts(100, 'contacted');

    // Act
    const stats = computeDashboardStats(contacts);

    // Assert
    expect(stats.timeSaved).toBe('1h 15m');
  });

  it('does not mutate the contacts array it receives', () => {
    // Arrange
    const contacts = [makeContact('1', 'contacted'), makeContact('2', 'new')];
    const snapshot = JSON.parse(JSON.stringify(contacts));

    // Act
    computeDashboardStats(contacts);

    // Assert
    expect(contacts).toEqual(snapshot);
  });
});
