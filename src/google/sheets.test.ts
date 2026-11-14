import { describe, expect, it } from 'vitest';
import { parseSpreadsheetId } from './sheets';

describe('parseSpreadsheetId', () => {
  const fake = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-ab';
  it('accepts a bare ID', () => expect(parseSpreadsheetId(fake)).toBe(fake));
  it('extracts the ID from a URL', () =>
    expect(parseSpreadsheetId(`https://docs.google.com/spreadsheets/d/${fake}/edit#gid=0`)).toBe(fake));
  it('rejects junk', () => expect(parseSpreadsheetId('hello')).toBeNull());
});
