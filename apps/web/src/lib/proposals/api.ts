/**
 * Instancia de `ProposalsApi`. `getApis()` (lib/http/client.ts) aun no la registra; se crea aqui con la misma
 * configuracion y la misma instancia axios compartida. Cuando `getApis().proposals` exista, basta con
 * reemplazar este modulo por `getApis().proposals`.
 */
import { Configuration, ProposalsApi } from "@agent-core/agent-api-client";
import { getAgentBaseUrl, http } from "@/lib/http/client";

type GeneratedAgentAxios = ConstructorParameters<typeof ProposalsApi>[2];

let api: ProposalsApi | undefined;
export function getProposalsApi(): ProposalsApi {
  if (!api) {
    const config = new Configuration({ basePath: getAgentBaseUrl(), baseOptions: { withCredentials: true } });
    api = new ProposalsApi(config, config.basePath as string, http as unknown as GeneratedAgentAxios);
  }
  return api;
}
