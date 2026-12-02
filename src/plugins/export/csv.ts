import { stringifyCellValue } from '../../utils/serialization';
import { getGroupingName, isGrouping } from '../groupingRow/grouping.service';
import { CSVFormat, DataInput, Formatter } from './types';

const INITIAL: CSVFormat = {
  mime: 'text/csv',
  fileKind: 'csv',
  // BOM signature
  bom: true,
  columnDelimiter: ',',
  rowDelimiter: '\r\n',
  encoding: '',
};

export type CSVFormatter = (
  options: Partial<CSVFormat>,
  data: DataInput,
) => string;

// The ASCII character code 13 is called a Carriage Return or CR.
const CARRIAGE_RETURN = String.fromCharCode(13);
// Chr(13) followed by a Chr(10) that compose a proper CRLF.
const LINE_FEED = String.fromCharCode(10);
const DOUBLE_QT = String.fromCharCode(34);
const NO_BREAK_SPACE = String.fromCharCode(0xfeff);
const escapeRegex = new RegExp('"', 'g');
/** Return ISO text only for genuine, valid Dates, including other realms. */
function getDateIsoString(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  try {
    // The intrinsic checks the internal Date value without invoking overridden methods.
    return Date.prototype.toISOString.call(value);
  } catch {
    // Non-Date objects and invalid Dates retain their existing serialization.
    return undefined;
  }
}

export class ExportCsv implements Formatter {
  readonly options: Readonly<CSVFormat>;
  constructor(options: Partial<CSVFormat> = {}) {
    this.options = { ...INITIAL, ...options };
  }

  doExport({ data, headers, props }: DataInput) {
    let result = this.options.bom ? NO_BREAK_SPACE : '';

    // any header
    if (headers?.length > 0) {
      headers.forEach((header) => {
        // ignore empty
        if (!header.length) {
          return;
        }
        result += this.prepareHeader(header, this.options.columnDelimiter);
        result += this.options.rowDelimiter;
      });
    }

    data.forEach((rgRow, index) => {
      if (index > 0) {
        result += this.options.rowDelimiter;
      }
      // support grouping
      if (isGrouping(rgRow)) {
        result += this.parseCell(
          getGroupingName(rgRow),
          this.options.columnDelimiter,
        );
        return;
      }
      result += props
        .map((p) => this.parseCell(rgRow[p], this.options.columnDelimiter))
        .join(this.options.columnDelimiter);
    });

    return result;
  }

  private prepareHeader(columnHeaders: string[], columnDelimiter: string) {
    let result = '';
    const newColumnHeaders = columnHeaders.map((v) =>
      this.parseCell(v, columnDelimiter, true),
    );
    result += newColumnHeaders.join(columnDelimiter);
    return result;
  }

  private parseCell(value: any, columnDelimiter: string, force = false) {
    let escape = value;
    if (value === null) {
      return '';
    }
    if (typeof value !== 'string') {
      escape = getDateIsoString(value) ?? stringifyCellValue(value);
    }
    const toEscape = [CARRIAGE_RETURN, DOUBLE_QT, LINE_FEED, columnDelimiter];
    if (this.options.rowDelimiter) {
      toEscape.push(this.options.rowDelimiter);
    }
    if (typeof escape === 'undefined') {
      return '';
    }
    if (
      escape !== '' &&
      (force || toEscape.some((i) => escape.indexOf(i) >= 0))
    ) {
      return `"${escape.replace(escapeRegex, '""')}"`;
    }

    return escape;
  }
}
