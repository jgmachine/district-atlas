import { describe, expect, it } from 'vitest';
import {
  addressKey,
  categoryFor,
  cleanCdeName,
  formatPhone,
  isoFromUsDate,
  nameKey,
  normalizeUrl,
  parseTsv,
  shortNameFor,
  slugify,
  value,
  type CdeRow,
} from './normalize';

// Synthetic rows shaped like the CDE file; no real records are needed to test the rules.
const row = (fields: Partial<CdeRow>): CdeRow =>
  ({ Charter: 'N', EdOpsCode: 'TRAD', EILCode: 'ELEM', ...fields }) as CdeRow;

describe('CDE directory normalisation', () => {
  it('parses tab-separated text and treats "No Data" as absent', () => {
    const rows = parseTsv(
      'CDSCode\tSchool\tPhone\r\n"01234567890123"\tExample Elementary\tNo Data\r\n\r\n',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.CDSCode).toBe('01234567890123');
    expect(value(rows[0]!, 'Phone')).toBeUndefined();
    expect(value(rows[0]!, 'School')).toBe('Example Elementary');
  });

  it('rewrites directory-style names', () => {
    expect(cleanCdeName('Lincoln (Abraham L.) Junior High')).toBe('Abraham L. Lincoln Junior High');
    expect(cleanCdeName('Valley View High (Continuation)')).toBe('Valley View High');
    expect(cleanCdeName('Maple Elementary')).toBe('Maple Elementary');
  });

  it('matches a CDE name to the district name for the same school, and keeps levels apart', () => {
    expect(nameKey('Lincoln (Abraham L.) Junior High')).toBe(nameKey('Lincoln Jr. High'));
    expect(nameKey('Maple Avenue Elementary')).toBe(nameKey('Maple Elementary School'));
    expect(nameKey('Academy for Change')).toBe(nameKey('Academy For Change'));
    expect(nameKey('Lincoln High')).not.toBe(nameKey('Lincoln Junior High'));
  });

  it('derives short map labels', () => {
    expect(shortNameFor('Maple Elementary School')).toBe('Maple');
    expect(shortNameFor('Lincoln High School')).toBe('Lincoln High');
    expect(shortNameFor('Abraham L. Lincoln Junior High')).toBe('Abraham L. Lincoln Jr. High');
    expect(shortNameFor('School')).toBe('School');
  });

  it('recognises one campus written two ways', () => {
    expect(addressKey('290 Mill Avenue', 'Exampleville')).toBe(
      addressKey('290 Mill Ave.', 'Exampleville'),
    );
    expect(addressKey('2414 Hillcrest Road, Suite 3', 'Exampleville')).toBe(
      addressKey('2414 Hillcrest Rd', 'Exampleville'),
    );
    expect(addressKey('1163 East Seventh Street', 'Exampleville')).toBe(
      addressKey('1163 E 7th St', 'Exampleville'),
    );
    expect(addressKey('901 the Promenade', 'Exampleville')).toBe(
      addressKey('901 Promenade', 'Exampleville'),
    );
    expect(addressKey('100 Oak Street', 'Exampleville')).not.toBe(
      addressKey('100 Oak Street', 'Otherville'),
    );
  });

  it('assigns categories from level and education option', () => {
    expect(categoryFor(row({}))).toBe('elementary');
    expect(categoryFor(row({ EILCode: 'INTMIDJR' }))).toBe('junior-high');
    expect(categoryFor(row({ EILCode: 'HS' }))).toBe('high');
    expect(categoryFor(row({ EILCode: 'HS', EdOpsCode: 'CON' }))).toBe('alternative');
    expect(categoryFor(row({ EILCode: 'ELEMHIGH', EdOpsCode: 'ALTSOC' }))).toBe('alternative');
    // A K-5 school coded "Alternative School of Choice" is still an elementary school.
    expect(categoryFor(row({ EILCode: 'ELEM', EdOpsCode: 'ALTSOC' }))).toBe('elementary');
    expect(categoryFor(row({ EdOpsCode: 'SPEC' }))).toBe('special-services');
    expect(categoryFor(row({ Charter: 'Y', EILCode: 'HS' }))).toBe('charter');
    expect(categoryFor(row({ EILCode: 'UG' }))).toBe('other-district');
  });

  it('cleans links, phones and dates without inventing values', () => {
    expect(normalizeUrl('www.example-district.org')).toBe('https://www.example-district.org/');
    expect(normalizeUrl('http://lhs.example-district.org/')).toBe(
      'http://lhs.example-district.org/',
    );
    expect(normalizeUrl('not a url')).toBeUndefined();
    expect(normalizeUrl(undefined)).toBeUndefined();
    expect(formatPhone('5308913000')).toBe('(530) 891-3000');
    expect(formatPhone('(530) 891-3000', '20400')).toBe('(530) 891-3000 ext. 20400');
    expect(formatPhone(undefined)).toBeUndefined();
    expect(isoFromUsDate('06/30/2022')).toBe('2022-06-30');
    expect(isoFromUsDate('No Data')).toBeUndefined();
    expect(slugify('Lincoln Jr. High & Annex')).toBe('lincoln-jr-high-and-annex');
  });
});
