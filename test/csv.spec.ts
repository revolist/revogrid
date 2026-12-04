import { runInNewContext } from 'node:vm';
import { ExportCsv } from '../src/plugins/export/csv';
import type { DataInput } from '../src/plugins/export/types';

// BOM character prepended by default
const BOM = '\ufeff';

/** Export with bom:false (used by the majority of tests). */
function doExport(
  input: DataInput,
  options: ConstructorParameters<typeof ExportCsv>[0] = {},
) {
  return new ExportCsv({ bom: false, ...options }).doExport(input);
}

// ---------------------------------------------------------------------------
// ExportCsv.doExport
// ---------------------------------------------------------------------------
describe('ExportCsv', () => {
  describe('doExport — basic output', () => {
    it(
      String.raw`default options: output starts with BOM (﻿), header cells are force-quoted → "﻿"Name","Age"
Alice,25"`,
      () => {
        const result = new ExportCsv().doExport({
          data: [{ name: 'Alice', age: 25 }],
          headers: [['Name', 'Age']],
          props: ['name', 'age'],
        });
        expect(result).toBe(`${BOM}"Name","Age"\r\nAlice,25`);
      },
    );

    it('bom:false → output does not start with BOM, data rows only → "Alice,25"', () => {
      const result = doExport({
        data: [{ name: 'Alice', age: 25 }],
        headers: [],
        props: ['name', 'age'],
      });
      expect(result.startsWith(BOM)).toBe(false);
      expect(result).toBe('Alice,25');
    });

    it(
      String.raw`3 data rows → joined with "\r\n" row delimiter → "A\r\nB\r\nC"`,
      () => {
        const result = doExport({
          data: [{ n: 'A' }, { n: 'B' }, { n: 'C' }],
          headers: [],
          props: ['n'],
        });
        expect(result).toBe('A\r\nB\r\nC');
      },
    );
  });

  describe('doExport — cell escaping', () => {
    it('preserves nested boxed BigInt digits despite toJSON substitutions', () => {
      const digits = '9007199254740993';
      for (const value of [
        Object(BigInt(digits)),
        runInNewContext(`Object(BigInt("${digits}"))`),
      ]) {
        for (const replacement of ['2', undefined]) {
          value.toJSON = () => replacement;
          expect(
            doExport({
              data: [{ v: { id: value } }, { v: [value] }],
              headers: [],
              props: ['v'],
            }),
          ).toBe(`"{""id"":""${digits}""}"\r\n"[""${digits}""]"`);
        }
      }
    });

    it('uses the internal boxed BigInt value despite overridden or throwing toString methods', () => {
      const digits = '9007199254740993';
      for (const value of [
        Object(BigInt(digits)),
        runInNewContext(`Object(BigInt("${digits}"))`),
      ]) {
        for (const toString of [
          () => '2',
          () => {
            throw new Error('Must not call toString');
          },
        ]) {
          value.toString = toString;
          expect(
            doExport({
              data: [{ v: value }, { v: { boxed: value } }],
              headers: [],
              props: ['v'],
            }),
          ).toBe(`${digits}\r\n"{""boxed"":""${digits}""}"`);
        }
      }
    });

    it('serializes objects with spoofed BigInt tags as ordinary top-level and nested objects', () => {
      const value = { [Symbol.toStringTag]: 'BigInt', name: 'ordinary object' };
      expect(
        doExport({
          data: [{ v: value }, { v: { boxed: value } }],
          headers: [],
          props: ['v'],
        }),
      ).toBe(
        '"{""name"":""ordinary object""}"\r\n"{""boxed"":{""name"":""ordinary object""}}"',
      );
    });

    it('serializes top-level and nested boxed BigInt from another realm without losing precision', () => {
      const value = runInNewContext('Object(BigInt("9007199254740993"))');
      expect(
        doExport({
          data: [{ v: value }, { v: { boxed: value } }],
          headers: [],
          props: ['v'],
        }),
      ).toBe('9007199254740993\r\n"{""boxed"":""9007199254740993""}"');
    });

    it('serializes nested primitive and boxed BigInt without losing precision', () => {
      const value = BigInt('9007199254740993');
      expect(
        doExport({
          data: [{ v: { primitive: value, boxed: Object(value) } }],
          headers: [],
          props: ['v'],
        }),
      ).toBe(
        '"{""primitive"":""9007199254740993"",""boxed"":""9007199254740993""}"',
      );
    });

    it('serializes a top-level primitive BigInt without losing precision', () => {
      const value = BigInt('9007199254740993');
      expect(
        doExport({
          data: [{ v: value }],
          headers: [],
          props: ['v'],
        }),
      ).toBe('9007199254740993');
    });

    it('serializes a top-level boxed BigInt without losing precision', () => {
      const value = Object(BigInt('9007199254740993'));
      expect(
        doExport({
          data: [{ v: value }],
          headers: [],
          props: ['v'],
        }),
      ).toBe('9007199254740993');
    });

    it('value "Hello, World" → ""Hello, World"" (comma triggers double-quote wrapping)', () => {
      expect(
        doExport({ data: [{ v: 'Hello, World' }], headers: [], props: ['v'] }),
      ).toBe('"Hello, World"');
    });

    it('value `say "hi"` → `"say ""hi"""` (embedded quotes are doubled per RFC 4180)', () => {
      expect(
        doExport({ data: [{ v: 'say "hi"' }], headers: [], props: ['v'] }),
      ).toBe('"say ""hi"""');
    });

    it(
      String.raw`value "line1
line2" → wrapped in double quotes (newline character triggers quoting)`,
      () => {
        expect(
          doExport({
            data: [{ v: 'line1\nline2' }],
            headers: [],
            props: ['v'],
          }),
        ).toContain('"');
      },
    );

    it('value undefined → "" (missing cell values output as empty string)', () => {
      expect(
        doExport({ data: [{ v: undefined }], headers: [], props: ['v'] }),
      ).toBe('');
    });

    it('value null → "" (null cells export empty, not the word null)', () => {
      expect(doExport({ data: [{ v: null }], headers: [], props: ['v'] })).toBe(
        '',
      );
      expect(
        doExport({
          data: [{ a: 'x', v: null, b: 'y' }],
          headers: [],
          props: ['a', 'v', 'b'],
        }),
      ).toBe('x,,y');
    });

    it('value Date → ISO string without extra quotes', () => {
      const d = new Date('2024-01-02T03:04:05.000Z');
      expect(doExport({ data: [{ v: d }], headers: [], props: ['v'] })).toBe(
        '2024-01-02T03:04:05.000Z',
      );
    });

    it('serializes a valid Date from another realm as ISO text', () => {
      const value = runInNewContext('new Date("2024-01-02T03:04:05.000Z")');
      expect(
        doExport({ data: [{ v: value }], headers: [], props: ['v'] }),
      ).toBe('2024-01-02T03:04:05.000Z');
    });

    it('uses the internal Date value without calling overridden methods', () => {
      for (const method of ['getTime', 'toISOString'] as const) {
        const value = new Date('2024-01-02T03:04:05.000Z');
        value[method] = () => {
          throw new Error('Must not call ' + method);
        };
        expect(
          doExport({ data: [{ v: value }], headers: [], props: ['v'] }),
        ).toBe('2024-01-02T03:04:05.000Z');
      }
    });

    it('preserves existing serialization for invalid Dates in either realm', () => {
      for (const value of [new Date(NaN), runInNewContext('new Date(NaN)')]) {
        expect(
          doExport({ data: [{ v: value }], headers: [], props: ['v'] }),
        ).toBe('null');
      }
    });

    it('serializes a spoofed Date tag as an ordinary object', () => {
      const value = { [Symbol.toStringTag]: 'Date', name: 'ordinary object' };
      expect(
        doExport({ data: [{ v: value }], headers: [], props: ['v'] }),
      ).toBe('"{""name"":""ordinary object""}"');
    });

    it('preserves custom JSON serialization for a Date proxy without an internal Date value', () => {
      const target = new Date('2024-01-02T03:04:05.000Z');
      target.toJSON = () => 'custom';
      const value = new Proxy(target, {});
      expect(
        doExport({ data: [{ v: value }], headers: [], props: ['v'] }),
      ).toBe('"""custom"""');
    });
  });

  describe('doExport — headers', () => {
    it(
      String.raw`headers=[["Group A"],["Col 1"]] → ""Group A"
"Col 1"
1" (two header rows above data)`,
      () => {
        const result = doExport({
          data: [{ a: '1' }],
          headers: [['Group A'], ['Col 1']],
          props: ['a'],
        });
        expect(result).toBe('"Group A"\r\n"Col 1"\r\n1');
      },
    );

    it(
      String.raw`headers=[[],["Col 1"]] → ""Col 1"
1" (empty header row [] is skipped)`,
      () => {
        const result = doExport({
          data: [{ a: '1' }],
          headers: [[], ['Col 1']],
          props: ['a'],
        });
        expect(result).toBe('"Col 1"\r\n1');
      },
    );
  });

  describe('doExport — custom delimiters', () => {
    it('quotes cells containing the configured row delimiter', () => {
      const result = doExport(
        {
          data: [{ v: 'red|blue' }, { v: 'green' }],
          headers: [],
          props: ['v'],
        },
        { rowDelimiter: '|' },
      );
      expect(result).toBe('"red|blue"|green');
    });

    it('columnDelimiter=";": {a:"1",b:"2"} → "1;2" (semicolon used instead of comma)', () => {
      expect(
        doExport(
          { data: [{ a: '1', b: '2' }], headers: [], props: ['a', 'b'] },
          { columnDelimiter: ';' },
        ),
      ).toBe('1;2');
    });
  });
});
