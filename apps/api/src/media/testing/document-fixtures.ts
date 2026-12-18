/** Buffers de documentos para tests (sin binarios versionados): PDF minimo, zips OOXML y variantes hostiles. */
import { crc32 } from 'node:zlib';

export interface ZipItem {
  name: string;
  data?: Buffer | string;
  /** Tamano descomprimido declarado en el directorio central (para simular zip bombs sin generar los bytes). */
  fakeUncompressed?: number;
  /** Tamano comprimido declarado (por defecto el real). */
  fakeCompressed?: number;
}

/** Zip valido (metodo `stored`) con directorio central y EOCD; los tamanos falsos solo afectan al directorio central. */
export function buildZip(items: ZipItem[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const it of items) {
    const name = Buffer.from(it.name, 'utf8');
    const data = Buffer.isBuffer(it.data) ? it.data : Buffer.from(it.data ?? '', 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(it.fakeCompressed ?? data.length, 20);
    cd.writeUInt32LE(it.fakeUncompressed ?? data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += 30 + name.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(items.length, 8);
  eocd.writeUInt16LE(items.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

const CT = { name: '[Content_Types].xml', data: '<Types/>' };

export const docxBytes = (): Buffer => buildZip([CT, { name: 'word/document.xml', data: '<w:document/>' }]);
export const xlsxBytes = (): Buffer => buildZip([CT, { name: 'xl/workbook.xml', data: '<workbook/>' }]);
export const xlsmBytes = (): Buffer => buildZip([CT, { name: 'xl/workbook.xml', data: '<workbook/>' }, { name: 'xl/vbaProject.bin', data: 'macro' }]);
export const pptxBytes = (): Buffer => buildZip([CT, { name: 'ppt/presentation.xml', data: '<p/>' }]);
/** Directorio central que declara 1 GiB descomprimido en una entrada de pocos bytes. */
export const zipBombBytes = (): Buffer => buildZip([CT, { name: 'word/document.xml', data: 'x', fakeUncompressed: 1024 * 1024 * 1024, fakeCompressed: 400 * 1024 }]);
/** Muchas entradas pequenas. */
export const manyEntriesZip = (n: number): Buffer => buildZip([CT, { name: 'word/document.xml', data: 'x' }, ...Array.from({ length: n }, (_, i) => ({ name: `f/${i}.txt`, data: 'a' }))]);

export const pdfBytes = (extra = ''): Buffer => Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n${extra}trailer\n<< /Root 1 0 R >>\n%%EOF\n`, 'latin1');
export const encryptedPdfBytes = (): Buffer => pdfBytes('<< /Encrypt 9 0 R >>\n');
export const csvBytes = (): Buffer => Buffer.from('fecha,concepto,monto\n2026-12-01,Carne,1884.00\n', 'utf8');
export const txtBytes = (): Buffer => Buffer.from('Notas de la reunion: revisar proveedores.\n', 'utf8');
export const csvWithNul = (): Buffer => Buffer.concat([csvBytes(), Buffer.from([0x00]), csvBytes()]);
export const elfBytes = (): Buffer => Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(64)]);
export const mzBytes = (): Buffer => Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64)]);

// ---- OLE2 / CFB (xls, doc, msg) -------------------------------------------------------------------------------------

export interface CfbEntry { name: string; type: 1 | 2 }

/**
 * Contenedor CFB v3 minimo (sectores de 512 B): una FAT y el directorio. Solo escribe lo que lee el inspector (header, FAT y
 * directorio); los streams no tienen datos. `opts.loop` hace que la cadena del directorio apunte a si misma (corrupto).
 */
export function buildCfb(entries: CfbEntry[], opts: { loop?: boolean; truncateTo?: number } = {}): Buffer {
  const all: Array<{ name: string; type: number }> = [{ name: 'Root Entry', type: 5 }, ...entries];
  const dirSectors = Math.ceil(all.length / 4); // sector 0 = FAT, 1..n = directorio
  const header = Buffer.alloc(512);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(header, 0);
  header.writeUInt16LE(0x003e, 24);
  header.writeUInt16LE(3, 26);
  header.writeUInt16LE(0xfffe, 28);
  header.writeUInt16LE(9, 30);
  header.writeUInt16LE(6, 32);
  header.writeUInt32LE(1, 44); // numero de sectores FAT
  header.writeUInt32LE(1, 48); // primer sector del directorio
  header.writeUInt32LE(4096, 56);
  header.writeUInt32LE(0xfffffffe, 60);
  header.writeUInt32LE(0xfffffffe, 68);
  header.fill(0xff, 76, 512);
  header.writeUInt32LE(0, 76); // DIFAT[0] = sector 0
  const fat = Buffer.alloc(512, 0xff);
  fat.writeUInt32LE(0xfffffffd, 0); // el sector 0 es FAT
  for (let i = 0; i < dirSectors; i++) fat.writeUInt32LE(i === dirSectors - 1 ? (opts.loop ? 1 : 0xfffffffe) : 2 + i, (1 + i) * 4);
  const dir = Buffer.alloc(dirSectors * 512);
  all.forEach((e, i) => {
    const o = i * 128;
    const name = Buffer.from(e.name, 'utf16le');
    name.copy(dir, o);
    dir.writeUInt16LE(name.length + 2, o + 64);
    dir[o + 66] = e.type;
    dir.writeUInt32LE(0xffffffff, o + 68);
    dir.writeUInt32LE(0xffffffff, o + 72);
    dir.writeUInt32LE(0xffffffff, o + 76);
  });
  const out = Buffer.concat([header, fat, dir]);
  return opts.truncateTo === undefined ? out : out.subarray(0, opts.truncateTo);
}

export const xlsBytes = (): Buffer => buildCfb([{ name: 'Workbook', type: 2 }, { name: '\u0005SummaryInformation', type: 2 }]);
export const xlsBiff5Bytes = (): Buffer => buildCfb([{ name: 'Book', type: 2 }]);
export const xlsWithMacrosBytes = (): Buffer => buildCfb([{ name: 'Workbook', type: 2 }, { name: '_VBA_PROJECT_CUR', type: 1 }]);
export const docBytes = (): Buffer => buildCfb([{ name: 'WordDocument', type: 2 }, { name: '1Table', type: 2 }]);
export const msgBytes = (): Buffer => buildCfb([{ name: '__properties_version1.0', type: 2 }]);
export const xlsLoopBytes = (): Buffer => buildCfb([{ name: 'Workbook', type: 2 }], { loop: true });
