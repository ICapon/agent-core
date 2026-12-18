import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-271: a finance entry can point to its receipt photo (`media_assets`, kind `finance_receipt`). */
export class FinanceEntryReceipt1797000000000 implements MigrationInterface {
  name = 'FinanceEntryReceipt1797000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "finance_entries" ADD "receipt_media_id" uuid`);
    await q.query(`ALTER TABLE "finance_entries" ADD CONSTRAINT "FK_finance_entries_receipt_media" FOREIGN KEY ("receipt_media_id") REFERENCES "media_assets"("id") ON DELETE SET NULL`);
    await q.query(`CREATE INDEX "IDX_finance_entries_receipt_media" ON "finance_entries" ("receipt_media_id") WHERE "receipt_media_id" IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "IDX_finance_entries_receipt_media"`);
    await q.query(`ALTER TABLE "finance_entries" DROP CONSTRAINT "FK_finance_entries_receipt_media"`);
    await q.query(`ALTER TABLE "finance_entries" DROP COLUMN "receipt_media_id"`);
  }
}
