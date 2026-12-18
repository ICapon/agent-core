import { MigrationInterface, QueryRunner } from 'typeorm';

/** Meta OAuth `state` is also bound to the organization and the session (access-token jti) that started the flow. */
export class MetaOauthStateBinding1797700000000 implements MigrationInterface {
  name = 'MetaOauthStateBinding1797700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM "meta_oauth_states"`); // short-lived rows from the previous shape: users just restart the flow
    await q.query(`ALTER TABLE "meta_oauth_states" ADD COLUMN "organization_id" uuid NOT NULL`);
    await q.query(`ALTER TABLE "meta_oauth_states" ADD COLUMN "session_id" character varying(64) NOT NULL`);
    await q.query(
      `ALTER TABLE "meta_oauth_states" ADD CONSTRAINT "FK_meta_oauth_states_org" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "meta_oauth_states" DROP CONSTRAINT "FK_meta_oauth_states_org"`);
    await q.query(`ALTER TABLE "meta_oauth_states" DROP COLUMN "session_id"`);
    await q.query(`ALTER TABLE "meta_oauth_states" DROP COLUMN "organization_id"`);
  }
}
