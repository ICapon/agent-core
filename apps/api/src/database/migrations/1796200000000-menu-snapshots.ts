import { MigrationInterface, QueryRunner } from 'typeorm';

/** KAN-133/136: `menu_versions` pasa a guardar snapshots de menu por sucursal y plataforma (canonico + raw + hash + diff). */
export class MenuSnapshots1796200000000 implements MigrationInterface {
  name = 'MenuSnapshots1796200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "menu_versions" ADD "branch_id" uuid`);
    await q.query(`ALTER TABLE "menu_versions" ADD "platform" "public"."platform"`);
    await q.query(`ALTER TABLE "menu_versions" ADD "raw" jsonb`);
    await q.query(`ALTER TABLE "menu_versions" ADD "content_hash" character varying(64)`);
    await q.query(`ALTER TABLE "menu_versions" ADD "diff" jsonb`);
    await q.query(`ALTER TABLE "menu_versions" ADD "synced_at" TIMESTAMP WITH TIME ZONE`);
    await q.query(
      `ALTER TABLE "menu_versions" ADD CONSTRAINT "FK_b256057c598b7da439a26cbf111" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await q.query(`CREATE INDEX "IDX_menu_versions_branch_id" ON "menu_versions" ("branch_id")`);
    await q.query(
      `CREATE UNIQUE INDEX "UQ_menu_versions_branch_platform_number" ON "menu_versions" ("branch_id", "platform", "number") WHERE branch_id IS NOT NULL`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "public"."UQ_menu_versions_branch_platform_number"`);
    await q.query(`DROP INDEX "public"."IDX_menu_versions_branch_id"`);
    await q.query(`ALTER TABLE "menu_versions" DROP CONSTRAINT "FK_b256057c598b7da439a26cbf111"`);
    for (const c of ['synced_at', 'diff', 'content_hash', 'raw', 'platform', 'branch_id']) {
      await q.query(`ALTER TABLE "menu_versions" DROP COLUMN "${c}"`);
    }
  }
}
