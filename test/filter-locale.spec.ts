import eq, { notEq } from '../src/plugins/filter/conditions/equal';
import contains, { notContains } from '../src/plugins/filter/conditions/string/contains';
import beginsWith from '../src/plugins/filter/conditions/string/beginswith';
import { getFilterLocale } from '../src/plugins/filter/conditions/locale';

describe('locale-aware text filters', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  function setLanguage(language: string) {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language },
    });
  }

  afterEach(() => {
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    } else {
      Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  it.each(['tr-TR', 'az-Latn-AZ'])('matches dotted and dotless I in %s', language => {
    setLanguage(language);
    expect(eq('ISPARTA', 'ısparta')).toBe(true);
    expect(eq('ISPARTA', 'isparta')).toBe(false);
    expect(eq('İZMİR', 'izmir')).toBe(true);
    expect(notEq('ISPARTA', 'ısparta')).toBe(false);
    expect(notEq('ISPARTA', 'isparta')).toBe(true);
    expect(contains('City: ISPARTA', 'ısparta')).toBe(true);
    expect(contains('City: ISPARTA', 'isparta')).toBe(false);
    expect(contains('City: İZMİR', 'izmir')).toBe(true);
    expect(notContains('City: ISPARTA', 'ısparta')).toBe(false);
    expect(notContains('City: ISPARTA', 'isparta')).toBe(true);
    expect(beginsWith('ISPARTA, Türkiye', 'ısparta')).toBe(true);
    expect(beginsWith('ISPARTA, Türkiye', 'isparta')).toBe(false);
    expect(beginsWith('İZMİR, Türkiye', 'izmir')).toBe(true);
  });

  it('handles Lithuanian combining accents', () => {
    setLanguage('lt-LT');
    expect(eq('I\u0301', 'i\u0307\u0301')).toBe(true);
    expect(contains('xI\u0301y', 'i\u0307\u0301')).toBe(true);
    expect(beginsWith('I\u0301x', 'i\u0307\u0301')).toBe(true);
  });

  it('preserves ordinary casing and observes a changed browser language', () => {
    setLanguage('en-US');
    expect(eq('ISPARTA', 'isparta')).toBe(true);
    expect(contains('City: ISPARTA', 'ısparta')).toBe(false);
    setLanguage('tr-TR');
    expect(eq('ISPARTA', 'isparta')).toBe(false);
    expect(contains('City: ISPARTA', 'ısparta')).toBe(true);
    setLanguage('en-GB');
    expect(beginsWith('ISPARTA', 'is')).toBe(true);
  });

  it('falls back to the runtime locale without a navigator', () => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: undefined,
    });
    expect(getFilterLocale()).toBe(new Intl.DateTimeFormat().resolvedOptions().locale.split('-', 1)[0]);
    expect(eq('ABC', 'abc')).toBe(true);
  });
});
