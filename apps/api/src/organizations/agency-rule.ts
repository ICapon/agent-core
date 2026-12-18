import { EntityManager } from 'typeorm';
import { Membership, Organization, OrgType, User } from '../database/entities';

/**
 * Regla de negocio (KAN-46): al crear la 2a organizacion de un usuario, esa organizacion nueva
 * pasa a `type=agency`. La 1a (la del registro) conserva su tipo; las siguientes tambien nacen
 * como `agency`. Solo se toca la organizacion recien creada: nunca se degrada ni se reescribe
 * una existente, por lo que la regla es idempotente.
 *
 * Debe llamarse dentro de la transaccion del alta, DESPUES de insertar la membership. Bloquea
 * la fila del usuario (`FOR UPDATE`) para serializar altas concurrentes del mismo usuario y que
 * el conteo de membresias sea consistente. Cuenta tambien las organizaciones archivadas.
 */
export async function applyAgencyRule(em: EntityManager, userId: string, newOrgId: string): Promise<void> {
  await em.getRepository(User).createQueryBuilder('u').setLock('pessimistic_write').where('u.id = :userId', { userId }).getOne();
  const count = await em.getRepository(Membership).count({ where: { userId } });
  if (count >= 2) {
    await em.getRepository(Organization).update({ id: newOrgId, type: OrgType.restaurant }, { type: OrgType.agency });
  }
}
