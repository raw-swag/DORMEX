import zlib from 'zlib';

export interface ParsedWorkbook {
  sheetNames: string[];
  sheets: Record<string, string[][]>;
}

const XML_ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeXmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (_m, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const cp = parseInt(entity.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : _m;
    }
    if (entity.startsWith('#')) {
      const cp = parseInt(entity.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : _m;
    }
    return XML_ENTITY_MAP[entity] ?? _m;
  });
}

function columnLettersToIndex(colRef: string): number {
  const letters = colRef.replace(/[^A-Z]/gi, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

/**
 * Pure-Node ZIP archive entry reader using End-of-Central-Directory (EOCD).
 * Supports STORE (method 0) and DEFLATE (method 8), which cover standard .xlsx files.
 */
function unzipEntries(buffer: Buffer): Map<string, Buffer> {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error('INVALID_XLSX: File buffer is empty or corrupted');
  }

  // Locate EOCD signature 0x06054b50 from the tail (comment can be up to 65535 bytes)
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('INVALID_XLSX: File is not a valid ZIP/XLSX workbook');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, Buffer>();

  let ptr = centralDirOffset;
  for (let idx = 0; idx < totalEntries && ptr + 46 <= buffer.length; idx++) {
    const sig = buffer.readUInt32LE(ptr);
    if (sig !== 0x02014b50) {
      break;
    }

    const compressionMethod = buffer.readUInt16LE(ptr + 10);
    const compressedSize = buffer.readUInt32LE(ptr + 20);
    const fileNameLen = buffer.readUInt16LE(ptr + 28);
    const extraLen = buffer.readUInt16LE(ptr + 30);
    const commentLen = buffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = buffer.readUInt32LE(ptr + 42);

    const fileName = buffer.toString('utf8', ptr + 46, ptr + 46 + fileNameLen);
    ptr += 46 + fileNameLen + extraLen + commentLen;

    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) {
      continue;
    }

    const compressedSlice = buffer.subarray(dataStart, dataEnd);
    if (compressionMethod === 0) {
      entries.set(fileName, Buffer.from(compressedSlice));
    } else if (compressionMethod === 8) {
      entries.set(fileName, zlib.inflateRawSync(compressedSlice));
    }
  }

  return entries;
}

function parseSharedStrings(xmlText: string | undefined): string[] {
  if (!xmlText) return [];
  const strings: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xmlText)) !== null) {
    const body = siMatch[1];
    const tRegex = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g;
    let combined = '';
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(body)) !== null) {
      combined += decodeXmlEntities(tMatch[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function parseWorksheetRows(xmlText: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(xmlText)) !== null) {
    const rowBody = rowMatch[1];
    const cells: string[] = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cellMatch: RegExpExecArray | null;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const cellBody = cellMatch[2];

      const refMatch = attrs.match(/\br="([A-Z]+\d+)"/i);
      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const colIdx = refMatch ? columnLettersToIndex(refMatch[1]) : cells.length;
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tRegex = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(cellBody)) !== null) {
          value += decodeXmlEntities(tMatch[1]);
        }
      } else {
        const vMatch = cellBody.match(/<v(?:\s+[^>]*)?>([\s\S]*?)<\/v>/);
        if (vMatch) {
          const rawVal = decodeXmlEntities(vMatch[1]);
          if (cellType === 's') {
            const ssIdx = parseInt(rawVal, 10);
            value = Number.isFinite(ssIdx) && ssIdx >= 0 && ssIdx < sharedStrings.length
              ? sharedStrings[ssIdx]
              : '';
          } else {
            value = rawVal;
          }
        }
      }

      while (cells.length <= colIdx) {
        cells.push('');
      }
      cells[colIdx] = value.trim();
    }

    if (cells.some((c) => c.length > 0)) {
      rows.push(cells);
    }
  }

  return rows;
}

/**
 * Parse an .xlsx binary buffer into sheet names and 2D string cell arrays without mutating the source file.
 */
export function parseXlsxBuffer(buffer: Buffer): ParsedWorkbook {
  const entries = unzipEntries(buffer);
  const workbookXml = entries.get('xl/workbook.xml')?.toString('utf8');
  const relsXml = entries.get('xl/_rels/workbook.xml.rels')?.toString('utf8');
  if (!workbookXml || !relsXml) {
    throw new Error('INVALID_XLSX: Missing xl/workbook.xml or relationships in workbook');
  }

  const sharedStrings = parseSharedStrings(entries.get('xl/sharedStrings.xml')?.toString('utf8'));

  // Map rId -> target path
  const relMap = new Map<string, string>();
  const relRegex = /<Relationship\b([^>]*)\/>/g;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRegex.exec(relsXml)) !== null) {
    const attrs = relMatch[1];
    const idMatch = attrs.match(/\bId="([^"]+)"/);
    const targetMatch = attrs.match(/\bTarget="([^"]+)"/);
    if (idMatch && targetMatch) {
      const normalizedTarget = targetMatch[1].replace(/^\/+/, '').startsWith('xl/')
        ? targetMatch[1].replace(/^\/+/, '')
        : `xl/${targetMatch[1].replace(/^\/+/, '')}`;
      relMap.set(idMatch[1], normalizedTarget);
    }
  }

  const sheetNames: string[] = [];
  const sheets: Record<string, string[][]> = {};
  const sheetRegex = /<sheet\b([^>]*)\/>/g;
  let sheetMatch: RegExpExecArray | null;

  while ((sheetMatch = sheetRegex.exec(workbookXml)) !== null) {
    const attrs = sheetMatch[1];
    const nameMatch = attrs.match(/\bname="([^"]+)"/);
    const ridMatch = attrs.match(/\br:id="([^"]+)"/);
    if (!nameMatch || !ridMatch) continue;

    const sheetName = decodeXmlEntities(nameMatch[1]);
    const targetPath = relMap.get(ridMatch[1]);
    const sheetXml = targetPath ? entries.get(targetPath)?.toString('utf8') : undefined;
    sheetNames.push(sheetName);
    sheets[sheetName] = sheetXml ? parseWorksheetRows(sheetXml, sharedStrings) : [];
  }

  return { sheetNames, sheets };
}

/**
 * Parse RFC-4180 CSV text into rows of string values.
 */
export function parseCsvText(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && csvText[i + 1] === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
  return rows;
}
