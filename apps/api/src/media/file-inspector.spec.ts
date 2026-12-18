import { FileRejectedError, FILE_INSPECTORS, inspectFile, inspectorsFor, resolveDeclaredMime, type InspectInput } from './file-inspector';
import {
  buildCfb, docBytes, msgBytes, xlsBiff5Bytes, xlsBytes, xlsLoopBytes, xlsWithMacrosBytes, buildZip, csvBytes, csvWithNul, docxBytes, elfBytes, encryptedPdfBytes, manyEntriesZip, mzBytes, pdfBytes, pptxBytes, txtBytes, xlsmBytes, xlsxBytes, zipBombBytes,
} from './testing/document-fixtures';
import { jpegBytes, pngBytes, SVG_BYTES } from './testing/fixtures';

const input = (b: Buffer, declaredMime = 'application/octet-stream', headBytes = 64 * 1024): InspectInput => ({
  head: b.subarray(0, headBytes), sizeBytes: b.length, declaredMime,
  readRange: async (s, e) => b.subarray(s, e + 1),
});
const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof FileRejectedError ? e.code : `other:${String(e)}`));

describe('file inspector (strategy image | document)', () => {
  it('orders image first and exposes bytes per family', () => {
    expect(FILE_INSPECTORS.map((i) => i.family)).toEqual(['image', 'document']);
    expect(inspectorsFor('finance_receipt').map((i) => i.family)).toEqual(['image']);
    expect(inspectorsFor('report').map((i) => i.family)).toEqual(['image', 'document']);
  });

  it('keeps images working (also under document kinds)', async () => {
    expect(await inspectFile('menu_item', input(pngBytes(4, 3)))).toMatchObject({ family: 'image', mime: 'image/png', ext: 'png', width: 4, height: 3 });
    expect(await inspectFile('report', input(jpegBytes(640, 480)))).toMatchObject({ family: 'image', mime: 'image/jpeg', width: 640 });
  });

  it('rejects documents under image-only kinds and svg everywhere', async () => {
    expect(await code(inspectFile('marketing_post', input(pdfBytes())))).toBe('unsupported_format');
    expect(await code(inspectFile('report', input(SVG_BYTES, 'image/svg+xml')))).toBe('unsupported_format');
  });

  it('detects pdf, flags encrypted ones with a warning', async () => {
    expect(await inspectFile('report', input(pdfBytes()))).toMatchObject({ family: 'document', mime: 'application/pdf', ext: 'pdf', warnings: [] });
    expect(await inspectFile('report', input(encryptedPdfBytes()))).toMatchObject({ warnings: ['pdf_encrypted'] });
    // /Encrypt solo en los ultimos 8 KiB (fuera de head)
    const big = Buffer.concat([pdfBytes(), Buffer.alloc(200_000, 0x20), Buffer.from('<< /Encrypt 1 0 R >>')]);
    expect(await inspectFile('report', input(big, 'application/pdf', 1024))).toMatchObject({ warnings: ['pdf_encrypted'] });
  });

  it('detects docx and xlsx from the central directory', async () => {
    expect(await inspectFile('finance_document', input(docxBytes()))).toMatchObject({ ext: 'docx', mime: expect.stringContaining('wordprocessingml') });
    expect(await inspectFile('finance_document', input(xlsxBytes()))).toMatchObject({ ext: 'xlsx', mime: expect.stringContaining('spreadsheetml') });
  });

  it('reads the central directory with readRange when it is outside the head', async () => {
    const big = buildZip([{ name: '[Content_Types].xml', data: '<Types/>' }, { name: 'word/document.xml', data: Buffer.alloc(300_000, 0x61) }]);
    const calls: Array<[number, number]> = [];
    const r = await inspectFile('report', { head: big.subarray(0, 1024), sizeBytes: big.length, declaredMime: 'x', readRange: async (s, e) => { calls.push([s, e]); return big.subarray(s, e + 1); } });
    expect(r.ext).toBe('docx');
    expect(calls.length).toBeGreaterThan(0);
  });

  it('rejects macros, other OOXML and zip bombs', async () => {
    expect(await code(inspectFile('report', input(xlsmBytes())))).toBe('macro_enabled');
    expect(await code(inspectFile('report', input(pptxBytes())))).toBe('unsupported_format');
    expect(await code(inspectFile('report', input(buildZip([{ name: 'a.txt', data: 'x' }]))))).toBe('unsupported_format');
    expect(await code(inspectFile('report', input(zipBombBytes())))).toBe('zip_bomb');
    expect(await code(inspectFile('report', input(manyEntriesZip(50)), { maxUncompressedBytes: 1e9, maxZipEntries: 10 }))).toBe('zip_bomb');
    const huge = buildZip([{ name: '[Content_Types].xml', data: '<T/>' }, { name: 'word/document.xml', data: 'x', fakeUncompressed: 300 * 1024 * 1024, fakeCompressed: 300 * 1024 * 1024 }]);
    expect(await code(inspectFile('report', input(huge)))).toBe('zip_bomb');
  });

  it('rejects broken zips as corrupt', async () => {
    const z = docxBytes();
    expect(await code(inspectFile('report', input(z.subarray(0, z.length - 10))))).toBe('corrupt');
  });

  it('accepts csv and txt by declared mime only, rejects binary text', async () => {
    expect(await inspectFile('report', input(csvBytes(), 'text/csv'))).toMatchObject({ ext: 'csv', mime: 'text/csv' });
    expect(await inspectFile('report', input(txtBytes(), 'text/plain'))).toMatchObject({ ext: 'txt' });
    expect(await inspectFile('report', input(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), csvBytes()]), 'text/csv'))).toMatchObject({ ext: 'csv' });
    expect(await code(inspectFile('report', input(csvBytes(), 'application/json')))).toBe('unsupported_format');
    expect(await code(inspectFile('report', input(csvWithNul(), 'text/csv')))).toBe('unsupported_format');
    expect(await code(inspectFile('report', input(Buffer.from([0x80, 0x81, 0x82, 0x83]), 'text/plain')))).toBe('unsupported_format');
  });

  it('tolerates a multibyte character cut at the end of head', async () => {
    const full = Buffer.from('a'.repeat(10) + 'ñ', 'utf8'); // ñ = 2 bytes
    const r = await inspectFile('report', { head: full.subarray(0, full.length - 1), sizeBytes: full.length, declaredMime: 'text/plain', readRange: async () => Buffer.alloc(0) });
    expect(r.ext).toBe('txt');
  });

  it('rejects executables even when renamed', async () => {
    expect(await code(inspectFile('report', input(elfBytes(), 'application/pdf')))).toBe('executable');
    expect(await code(inspectFile('report', input(mzBytes(), 'application/pdf')))).toBe('executable');
    expect(await code(inspectFile('report', input(Buffer.from('#!/bin/sh\nrm -rf /\n'), 'text/plain')))).toBe('executable');
    expect(await code(inspectFile('report', input(Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 2]), 'text/plain')))).toBe('executable');
  });

  describe('xls (OLE2 / CFB, KAN-324)', () => {
    it('accepts a workbook container (Workbook and BIFF5 Book streams) as xls', async () => {
      expect(await inspectFile('report', input(xlsBytes(), 'application/vnd.ms-excel'))).toMatchObject({ family: 'document', mime: 'application/vnd.ms-excel', ext: 'xls', warnings: [] });
      expect(await inspectFile('finance_document', input(xlsBiff5Bytes(), 'application/vnd.ms-excel'))).toMatchObject({ ext: 'xls' });
    });

    it('rejects other OLE2 containers (doc, msg) as unsupported_format', async () => {
      expect(await code(inspectFile('report', input(docBytes())))).toBe('unsupported_format');
      expect(await code(inspectFile('report', input(msgBytes())))).toBe('unsupported_format');
      expect(await code(inspectFile('report', input(buildCfb([]))))).toBe('unsupported_format');
    });

    it('rejects macro storages with macro_enabled', async () => {
      expect(await code(inspectFile('report', input(xlsWithMacrosBytes())))).toBe('macro_enabled');
      expect(await code(inspectFile('report', input(buildCfb([{ name: 'Book', type: 2 }, { name: 'Macros', type: 1 }]))))).toBe('macro_enabled');
    });

    it('rejects truncated, looping and bogus containers as corrupt', async () => {
      const good = xlsBytes();
      expect(await code(inspectFile('report', input(good.subarray(0, 300))))).toBe('corrupt');
      expect(await code(inspectFile('report', input(good.subarray(0, 600))))).toBe('corrupt');
      expect(await code(inspectFile('report', input(xlsLoopBytes())))).toBe('corrupt');
      const badShift = Buffer.from(good);
      badShift.writeUInt16LE(20, 30);
      expect(await code(inspectFile('report', input(badShift)))).toBe('corrupt');
      const badFat = Buffer.from(good);
      badFat.writeUInt32LE(0xffffff, 44);
      expect(await code(inspectFile('report', input(badFat)))).toBe('corrupt');
    });

    it('reads the directory by range when it is outside head', async () => {
      const b = xlsBytes();
      expect(await inspectFile('report', input(b, 'application/vnd.ms-excel', 512))).toMatchObject({ ext: 'xls' });
    });

    it('is not offered under image-only kinds', async () => {
      expect(await code(inspectFile('marketing_post', input(xlsBytes())))).toBe('unsupported_format');
    });

    it('keeps csv declared as application/vnd.ms-excel out of the xls path (resolved by extension)', async () => {
      expect(resolveDeclaredMime('application/vnd.ms-excel', 'ventas.CSV')).toBe('text/csv');
      expect(resolveDeclaredMime('application/vnd.ms-excel', 'ventas.xls')).toBe('application/vnd.ms-excel');
      expect(resolveDeclaredMime('application/vnd.ms-excel', 'ventas.doc')).toBeNull();
      expect(resolveDeclaredMime('application/pdf', 'x.pdf')).toBe('application/pdf');
      // csv real (texto) declarado como excel no se acepta como xls: el inspector exige firma OLE2
      expect(await code(inspectFile('report', input(csvBytes(), 'application/vnd.ms-excel')))).toBe('unsupported_format');
      expect(await inspectFile('report', input(csvBytes(), 'text/csv'))).toMatchObject({ ext: 'csv' });
    });
  });
});
