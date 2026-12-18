import type { MediaKind } from '../database/entities/media.entity';
import { inspectImage, INSPECT_BYTES } from './image-inspector';

/**
 * Inspector de archivos por familia (KAN-326): strategy sobre `image` | `document`. La familia imagen envuelve `inspectImage`
 * (sin cambios de comportamiento); la familia documento valida PDF, OOXML (docx/xlsx), csv y txt solo con magic bytes y el
 * directorio central del zip (sin dependencias, sin descomprimir nada). El MIME declarado por el cliente nunca se confia.
 * KAN-324: `.xls` (Excel 97-2003, contenedor OLE2/CFB) se valida por firma + directorio del contenedor (parseo minimo por rango).
 */
export type FileFamily = 'image' | 'document';

/** Que familias admite cada kind. Los kinds de documento admiten tambien imagenes (tickets/escaneos fotografiados). */
export const FAMILIES_BY_KIND: Record<MediaKind, readonly FileFamily[]> = {
  marketing_post: ['image'], menu_item: ['image'], menu_category: ['image'], finance_receipt: ['image'], other: ['image'],
  finance_document: ['document', 'image'], report: ['document', 'image'], document_other: ['document', 'image'],
};

export interface InspectInput {
  /** Primeros `inspectBytes` bytes del objeto (o todo si es menor). */
  head: Buffer;
  sizeBytes: number;
  /** MIME declarado por el cliente: solo desambigua csv vs txt; nunca se confia en el. */
  declaredMime: string;
  /** Lectura de un rango [start, endInclusive] del objeto (S3 ranged GET). Los zip leen el final del archivo. */
  readRange(start: number, endInclusive: number): Promise<Buffer>;
}

export interface InspectResult {
  family: FileFamily;
  mime: string;
  ext: string;
  width: number | null;
  height: number | null;
  /** No bloqueantes, p. ej. `pdf_encrypted`. */
  warnings: string[];
}

export type RejectCode = 'unsupported_format' | 'macro_enabled' | 'zip_bomb' | 'executable' | 'corrupt' | 'too_large';

export class FileRejectedError extends Error {
  constructor(readonly code: RejectCode, message: string) {
    super(message);
  }
}

/** Limites anti zip bomb; en runtime vienen de `AppConfig.documents`. */
export interface InspectLimits {
  maxUncompressedBytes: number;
  maxZipEntries: number;
}
export const DEFAULT_INSPECT_LIMITS: InspectLimits = { maxUncompressedBytes: 200 * 1024 * 1024, maxZipEntries: 10_000 };

export interface FileInspector {
  readonly family: FileFamily;
  /** Bytes iniciales que necesita `inspect` (imagen: 256 KiB como INSPECT_BYTES; documento: 64 KiB). */
  readonly inspectBytes: number;
  /** `null` = no es de mi familia (probar la siguiente). Lanza `FileRejectedError` si lo reconoce pero no es aceptable. */
  inspect(input: InspectInput, limits?: InspectLimits): Promise<InspectResult | null>;
}

export const MIME_PDF = 'application/pdf';
export const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Excel 97-2003 (KAN-324). Windows tambien reporta CSV con este MIME: ver `resolveDeclaredMime`. */
export const MIME_XLS = 'application/vnd.ms-excel';
/** Se rechazan por MIME declarado en `createMediaUpload` (xlsm/docm); por contenido, via `vbaProject.bin`. */
export const MACRO_MIME_RE = /macroenabled/i;

/** MIME -> extension de todas las familias (el export de `image-inspector.ts` no cambia). */
export const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  [MIME_PDF]: 'pdf', [MIME_DOCX]: 'docx', [MIME_XLSX]: 'xlsx', [MIME_XLS]: 'xls', 'text/csv': 'csv', 'text/plain': 'txt',
};

/**
 * Resuelve el MIME declarado con el nombre de archivo (solo para la ambiguedad de `application/vnd.ms-excel`):
 * `.csv` -> `text/csv`, `.xls` -> excel binario, cualquier otra extension -> `null` (415). El contenido se verifica despues
 * por contenido (csv: texto UTF-8; xls: firma OLE2 + directorio), nunca por el nombre.
 */
export function resolveDeclaredMime(mime: string, filename: string): string | null {
  if (mime !== MIME_XLS) return mime;
  const name = filename.trim().toLowerCase();
  if (name.endsWith('.csv')) return 'text/csv';
  return name.endsWith('.xls') ? MIME_XLS : null;
}

export const familyOfMime = (mime: string): FileFamily => (mime.toLowerCase().startsWith('image/') ? 'image' : 'document');

// ---- imagen ----------------------------------------------------------------------------------------------------------

export const imageInspector: FileInspector = {
  family: 'image',
  inspectBytes: INSPECT_BYTES,
  async inspect({ head }) {
    const info = inspectImage(head);
    return info ? { family: 'image', mime: info.mime, ext: info.ext, width: info.width, height: info.height, warnings: [] } : null;
  },
};

// ---- documento -------------------------------------------------------------------------------------------------------

const startsWith = (b: Buffer, sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v);
const EXECUTABLE_SIGS: number[][] = [
  [0x4d, 0x5a], // MZ (PE)
  [0x7f, 0x45, 0x4c, 0x46], // ELF
  [0xfe, 0xed, 0xfa, 0xce], [0xfe, 0xed, 0xfa, 0xcf], [0xce, 0xfa, 0xed, 0xfe], [0xcf, 0xfa, 0xed, 0xfe], // Mach-O
  [0xca, 0xfe, 0xba, 0xbe], // Mach-O fat / class Java
  [0x23, 0x21], // #!
];
const ZIP_SIG = [0x50, 0x4b, 0x03, 0x04];
const OLE_SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const MAX_RATIO = 200;
const MIN_RATIO_SIZE = 1024;
const EOCD_WINDOW = 64 * 1024 + 22;
const MAX_CENTRAL_DIRECTORY = 16 * 1024 * 1024;

interface ZipEntry { name: string; compressed: number; uncompressed: number }

/** Lee EOCD + directorio central; no descomprime nada. ZIP64 (>65534 entradas o >4 GiB) excede los limites: `zip_bomb`. */
async function readZipDirectory(input: InspectInput, limits: InspectLimits): Promise<ZipEntry[]> {
  const { sizeBytes, head } = input;
  const tailLen = Math.min(sizeBytes, EOCD_WINDOW);
  const tailStart = sizeBytes - tailLen;
  const tail = tailStart === 0 && head.length >= sizeBytes ? head.subarray(0, sizeBytes) : await input.readRange(tailStart, sizeBytes - 1);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50 && i + 22 + tail.readUInt16LE(i + 20) === tail.length) { eocd = i; break; }
  }
  if (eocd < 0) throw new FileRejectedError('corrupt', 'El archivo esta danado: no se encontro el directorio del zip');
  const total = tail.readUInt16LE(eocd + 10);
  const cdSize = tail.readUInt32LE(eocd + 12);
  const cdOffset = tail.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new FileRejectedError('zip_bomb', 'El archivo comprimido excede los limites permitidos (zip64)');
  }
  if (total > limits.maxZipEntries) throw new FileRejectedError('zip_bomb', `El archivo contiene demasiadas entradas (maximo ${limits.maxZipEntries})`);
  const eocdAbs = tailStart + eocd;
  if (total === 0 || cdSize > MAX_CENTRAL_DIRECTORY || cdOffset + cdSize > eocdAbs) {
    throw new FileRejectedError('corrupt', 'El archivo esta danado: directorio del zip invalido');
  }
  const cd = cdOffset >= tailStart ? tail.subarray(cdOffset - tailStart, cdOffset - tailStart + cdSize) : await input.readRange(cdOffset, cdOffset + cdSize - 1);
  if (cd.length < cdSize) throw new FileRejectedError('corrupt', 'El archivo esta danado: directorio del zip truncado');

  const entries: ZipEntry[] = [];
  let p = 0;
  for (let n = 0; n < total; n++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw new FileRejectedError('corrupt', 'El archivo esta danado: entrada de zip invalida');
    const compressed = cd.readUInt32LE(p + 20);
    const uncompressed = cd.readUInt32LE(p + 24);
    const nameLen = cd.readUInt16LE(p + 28);
    const next = p + 46 + nameLen + cd.readUInt16LE(p + 30) + cd.readUInt16LE(p + 32);
    if (next > cd.length) throw new FileRejectedError('corrupt', 'El archivo esta danado: entrada de zip truncada');
    entries.push({ name: cd.toString('utf8', p + 46, p + 46 + nameLen), compressed, uncompressed });
    p = next;
  }
  return entries;
}

function checkZipBomb(entries: ZipEntry[], limits: InspectLimits): void {
  let sum = 0;
  for (const e of entries) {
    sum += e.uncompressed;
    if (e.uncompressed >= MIN_RATIO_SIZE && e.uncompressed / Math.max(e.compressed, 1) > MAX_RATIO) {
      throw new FileRejectedError('zip_bomb', 'El archivo comprimido tiene una razon de compresion sospechosa');
    }
  }
  if (sum > limits.maxUncompressedBytes) throw new FileRejectedError('zip_bomb', 'El contenido descomprimido supera el maximo permitido');
}

async function inspectOoxml(input: InspectInput, limits: InspectLimits): Promise<InspectResult> {
  const entries = await readZipDirectory(input, limits);
  checkZipBomb(entries, limits);
  const names = new Set(entries.map((e) => e.name));
  if (entries.some((e) => e.name.toLowerCase().endsWith('vbaproject.bin'))) {
    throw new FileRejectedError('macro_enabled', 'Los archivos con macros no estan permitidos');
  }
  const docx = names.has('word/document.xml');
  const xlsx = names.has('xl/workbook.xml');
  if (!names.has('[Content_Types].xml') || docx === xlsx) {
    throw new FileRejectedError('unsupported_format', 'Formato no permitido; se aceptan: PDF, DOCX, XLSX, XLS, CSV, TXT');
  }
  return docx
    ? { family: 'document', mime: MIME_DOCX, ext: 'docx', width: null, height: null, warnings: [] }
    : { family: 'document', mime: MIME_XLSX, ext: 'xlsx', width: null, height: null, warnings: [] };
}

// ---- xls (OLE2 / CFB) ------------------------------------------------------------------------------------------------

const CFB_ENDOFCHAIN = 0xfffffffe;
const CFB_MAX_REGULAR = 0xfffffffa;
const CFB_MAX_DIR_ENTRIES = 8192;
const CFB_MAX_FAT_SECTORS = 4096;
const CFB_MAX_DIFAT_SECTORS = 64;
const CFB_WORKBOOK_STREAMS = new Set(['workbook', 'book']);
const CFB_MACRO_NAMES = new Set(['_vba_project_cur', 'vba', 'macros']);

const cfbCorrupt = (why: string) => new FileRejectedError('corrupt', `El archivo esta danado: ${why}`);

/** Lee el header y el directorio del contenedor CFB (solo rangos pequenos, sin tocar los streams). Limites duros contra bucles. */
async function readCfbDirectory(input: InspectInput): Promise<Array<{ name: string; type: number }>> {
  const { head, sizeBytes } = input;
  if (head.length < 512) throw cfbCorrupt('cabecera OLE2 incompleta');
  if (head.readUInt16LE(28) !== 0xfffe) throw cfbCorrupt('orden de bytes OLE2 invalido');
  const shift = head.readUInt16LE(30);
  if (shift !== 9 && shift !== 12) throw cfbCorrupt('tamano de sector OLE2 invalido');
  const ss = 1 << shift;
  const perFat = ss / 4;
  const readSector = async (id: number): Promise<Buffer> => {
    const off = (id + 1) * ss;
    if (off >= sizeBytes) throw cfbCorrupt('sector OLE2 fuera del archivo');
    const end = Math.min(off + ss, sizeBytes) - 1;
    const buf = off + ss <= head.length ? head.subarray(off, off + ss) : await input.readRange(off, end);
    return buf;
  };

  const numFat = head.readUInt32LE(44);
  const firstDir = head.readUInt32LE(48);
  if (numFat === 0 || numFat > CFB_MAX_FAT_SECTORS) throw cfbCorrupt('tabla FAT OLE2 invalida');
  const fatIds: number[] = [];
  for (let i = 0; i < 109 && fatIds.length < numFat; i++) {
    const v = head.readUInt32LE(76 + i * 4);
    if (v <= CFB_MAX_REGULAR) fatIds.push(v);
  }
  let difat = head.readUInt32LE(68);
  const difatCount = head.readUInt32LE(72);
  if (difatCount > CFB_MAX_DIFAT_SECTORS) throw cfbCorrupt('DIFAT OLE2 invalido');
  for (let n = 0; n < difatCount && difat <= CFB_MAX_REGULAR && fatIds.length < numFat; n++) {
    const sec = await readSector(difat);
    if (sec.length < ss) throw cfbCorrupt('DIFAT OLE2 truncado');
    for (let i = 0; i < perFat - 1 && fatIds.length < numFat; i++) {
      const v = sec.readUInt32LE(i * 4);
      if (v <= CFB_MAX_REGULAR) fatIds.push(v);
    }
    difat = sec.readUInt32LE(ss - 4);
  }

  const fatCache = new Map<number, Buffer>();
  const nextSector = async (id: number): Promise<number> => {
    const fi = Math.floor(id / perFat);
    const fatId = fatIds[fi];
    if (fatId === undefined) throw cfbCorrupt('cadena FAT OLE2 invalida');
    let fat = fatCache.get(fatId);
    if (!fat) { fat = await readSector(fatId); fatCache.set(fatId, fat); }
    const pos = (id % perFat) * 4;
    if (pos + 4 > fat.length) throw cfbCorrupt('cadena FAT OLE2 truncada');
    return fat.readUInt32LE(pos);
  };

  const maxDirSectors = Math.ceil((CFB_MAX_DIR_ENTRIES * 128) / ss);
  const seen = new Set<number>();
  const entries: Array<{ name: string; type: number }> = [];
  let sector = firstDir;
  while (sector <= CFB_MAX_REGULAR) {
    if (seen.has(sector) || seen.size >= maxDirSectors) throw cfbCorrupt('directorio OLE2 con bucle o demasiado grande');
    seen.add(sector);
    const buf = await readSector(sector);
    for (let p = 0; p + 128 <= buf.length; p += 128) {
      const type = buf[p + 66];
      const nameLen = buf.readUInt16LE(p + 64);
      if (type === 0 || nameLen < 2 || nameLen > 64) continue;
      entries.push({ name: buf.toString('utf16le', p, p + nameLen - 2), type });
    }
    sector = await nextSector(sector);
  }
  if (sector !== CFB_ENDOFCHAIN || !entries.some((e) => e.type === 5)) throw cfbCorrupt('directorio OLE2 invalido');
  return entries;
}

async function inspectXls(input: InspectInput): Promise<InspectResult> {
  const entries = await readCfbDirectory(input);
  const isWorkbook = entries.some((e) => e.type === 2 && CFB_WORKBOOK_STREAMS.has(e.name.toLowerCase()));
  if (!isWorkbook) throw new FileRejectedError('unsupported_format', 'Formato no permitido; se aceptan: PDF, DOCX, XLSX, XLS, CSV, TXT');
  if (entries.some((e) => CFB_MACRO_NAMES.has(e.name.toLowerCase()))) throw new FileRejectedError('macro_enabled', 'Los archivos con macros no estan permitidos');
  return { family: 'document', mime: MIME_XLS, ext: 'xls', width: null, height: null, warnings: [] };
}

/** Texto UTF-8 valido en `head` (tolera un caracter multibyte cortado al final si `head` no es el archivo completo). */
function isUtf8Text(head: Buffer, truncated: boolean): boolean {
  if (head.includes(0)) return false;
  const dec = new TextDecoder('utf-8', { fatal: true });
  for (let cut = 0; cut <= (truncated ? 3 : 0); cut++) {
    try {
      dec.decode(head.subarray(0, head.length - cut));
      return true;
    } catch {
      /* prueba recortando el caracter parcial */
    }
  }
  return false;
}

export const documentInspector: FileInspector = {
  family: 'document',
  inspectBytes: 64 * 1024,
  async inspect(input, limits = DEFAULT_INSPECT_LIMITS) {
    const { head, sizeBytes } = input;
    if (head.length === 0) return null;
    if (EXECUTABLE_SIGS.some((sig) => startsWith(head, sig))) throw new FileRejectedError('executable', 'Los archivos ejecutables no estan permitidos');

    if (head.subarray(0, 1024).includes('%PDF-', 0, 'latin1')) {
      const warnings: string[] = [];
      let encrypted = head.includes('/Encrypt', 0, 'latin1');
      if (!encrypted && sizeBytes > head.length) {
        const from = Math.max(head.length, sizeBytes - 8192);
        encrypted = (await input.readRange(from, sizeBytes - 1)).includes('/Encrypt', 0, 'latin1');
      }
      if (encrypted) warnings.push('pdf_encrypted');
      return { family: 'document', mime: MIME_PDF, ext: 'pdf', width: null, height: null, warnings };
    }

    if (startsWith(head, ZIP_SIG)) return inspectOoxml(input, limits);
    if (startsWith(head, OLE_SIG)) return inspectXls(input);

    if (isUtf8Text(head, sizeBytes > head.length)) {
      const declared = input.declaredMime.toLowerCase();
      if (declared === 'text/csv') return { family: 'document', mime: 'text/csv', ext: 'csv', width: null, height: null, warnings: [] };
      if (declared === 'text/plain') return { family: 'document', mime: 'text/plain', ext: 'txt', width: null, height: null, warnings: [] };
      throw new FileRejectedError('unsupported_format', 'Formato no permitido; se aceptan: PDF, DOCX, XLSX, XLS, CSV, TXT');
    }
    return null;
  },
};

export const FILE_INSPECTORS: readonly FileInspector[] = [imageInspector, documentInspector];

/** Inspectores que el kind admite, en orden de prueba. */
export function inspectorsFor(kind: MediaKind): FileInspector[] {
  const families = FAMILIES_BY_KIND[kind];
  return FILE_INSPECTORS.filter((i) => families.includes(i.family));
}

/** Cuantos bytes iniciales hay que leer para inspeccionar un asset de este kind. */
export const inspectBytesFor = (kind: MediaKind): number => Math.max(...inspectorsFor(kind).map((i) => i.inspectBytes));

/** `unsupported_format` (415) si ningun inspector permitido por el kind reconoce el archivo. */
export async function inspectFile(kind: MediaKind, input: InspectInput, limits: InspectLimits = DEFAULT_INSPECT_LIMITS): Promise<InspectResult> {
  for (const inspector of inspectorsFor(kind)) {
    const r = await inspector.inspect(input, limits);
    if (r) return r;
  }
  throw new FileRejectedError('unsupported_format', 'Formato no permitido para este tipo de archivo');
}
