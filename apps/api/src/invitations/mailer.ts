import { Injectable, Logger } from '@nestjs/common';

export const MAILER = Symbol('MAILER');

export interface InvitationEmail {
  to: string;
  organizationName: string;
  role: string;
  inviterName: string;
  inviteUrl: string;
  expiresAt: Date;
}

/** Envio de correo. v0.1: solo hay implementacion de log; el enlace copiable es el canal real. */
export interface Mailer {
  sendInvitation(mail: InvitationEmail): Promise<void>;
}

/** No envia nada: registra el evento SIN el enlace (el token es un secreto y no debe quedar en logs). */
@Injectable()
export class LogMailer implements Mailer {
  private readonly logger = new Logger('Mailer');

  async sendInvitation(mail: InvitationEmail): Promise<void> {
    this.logger.log(
      JSON.stringify({ event: 'mail.invitation.skipped', reason: 'sin proveedor de correo', role: mail.role, expiresAt: mail.expiresAt.toISOString() }),
    );
  }
}
