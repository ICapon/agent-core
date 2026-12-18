import { MigrationInterface, QueryRunner } from 'typeorm';

/** Photo posts: which library image (if any) a Meta post carries. */
export class MetaPostsMedia1797900000000 implements MigrationInterface {
  name = 'MetaPostsMedia1797900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "meta_posts" ADD COLUMN "media_asset_id" uuid`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "meta_posts" DROP COLUMN "media_asset_id"`);
  }
}
