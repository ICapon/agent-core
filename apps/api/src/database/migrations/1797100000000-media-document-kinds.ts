import { MigrationInterface, QueryRunner } from 'typeorm';

const BASE = `'marketing_post','menu_item','menu_category','finance_receipt','other'`;
const DOCS = `'finance_document','report','document_other'`;

/** KAN-325: `media_assets.kind` admite tambien la familia documento (aditivo; `down` restaura los 5 kinds de imagen). */
export class MediaDocumentKinds1797100000000 implements MigrationInterface {
  name = 'MediaDocumentKinds1797100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "media_assets" DROP CONSTRAINT "CK_media_assets_kind"`);
    await q.query(`ALTER TABLE "media_assets" ADD CONSTRAINT "CK_media_assets_kind" CHECK ("kind" IN (${BASE},${DOCS}))`);
    // el MIME de OOXML (73 caracteres) no cabia en varchar(64)
    await q.query(`ALTER TABLE "media_assets" ALTER COLUMN "content_type" TYPE character varying(128)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM "media_assets" WHERE "kind" IN (${DOCS})`);
    await q.query(`ALTER TABLE "media_assets" ALTER COLUMN "content_type" TYPE character varying(64)`);
    await q.query(`ALTER TABLE "media_assets" DROP CONSTRAINT "CK_media_assets_kind"`);
    await q.query(`ALTER TABLE "media_assets" ADD CONSTRAINT "CK_media_assets_kind" CHECK ("kind" IN (${BASE}))`);
  }
}
