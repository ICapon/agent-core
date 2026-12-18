/** Enlace de invitacion con el origen real de la web (el backend solo conoce AGENT_CORE_WEB_URL). */
export const inviteLink = (token: string) => `${window.location.origin}/invite/${token}`;
