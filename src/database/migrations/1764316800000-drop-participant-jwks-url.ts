import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Les participants s'authentifient avec client_id + secret (Keycloak) : le
 * switch n'a plus besoin de l'adresse de leur clé publique.
 */
export class DropParticipantJwksUrl1764316800000 implements MigrationInterface {
  name = 'DropParticipantJwksUrl1764316800000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE participants DROP COLUMN jwks_url`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE participants ADD COLUMN jwks_url text NOT NULL DEFAULT ''`,
    );
  }
}
