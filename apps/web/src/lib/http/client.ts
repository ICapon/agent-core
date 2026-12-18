/**
 * Unico modulo que instancia los clientes generados (`*Api`, openapi-generator typescript-axios).
 * Cadena: componente -> hook de TanStack Query (`lib/<feature>/queries.ts`) -> `*Api` -> axios.
 * Los componentes y paginas NO importan los clients generados (regla ESLint `no-restricted-imports`).
 */
import axios, { type AxiosInstance } from "axios";
import {
  AnalyticsApi,
  AuthApi,
  Configuration,
  DocumentsApi,
  FinanceApi,
  IntegrationsApi,
  InvitationsApi,
  MediaApi,
  MembersApi,
  MenuApi,
  MetaApi,
  OrganizationsApi,
  PlatformsApi,
  RestaurantsApi,
  TenantsApi,
} from "@agent-core/app-api-client";
import { Configuration as AgentConfiguration, ConversationsApi, MemoriesApi, MessagesApi } from "@agent-core/agent-api-client";
import { toApiError } from "./errors";

/**
 * Origen del gateway (los paths de los clients ya incluyen `/api/v1`).
 * Mismo origen tras nginx; en desarrollo, NEXT_PUBLIC_API_URL o http://localhost:8100.
 */
export function getApiBaseUrl(): string {
  const env = process.env.NEXT_PUBLIC_API_URL;
  if (env) return env.replace(/\/+$/, "");
  // `nx dev web` directo (:3100) habla con el API del host; tras nginx (:8080, aunque el web corra en modo dev
  // dentro del contenedor) se usa el mismo origen para evitar CORS.
  const direct = typeof window === "undefined" || window.location.port === "3100";
  if (process.env.NODE_ENV === "development" && direct) return "http://localhost:8100";
  return typeof window !== "undefined" ? window.location.origin : "http://localhost";
}

/** Mismo origen que la web (nginx enruta /api/agent/); override solo para desarrollo en el host. */
export function getAgentBaseUrl(): string {
  const env = process.env.NEXT_PUBLIC_AGENT_URL?.replace(/\/+$/, "");
  return env || (typeof window !== "undefined" ? window.location.origin : "http://localhost");
}

/** Instancia axios compartida: cookies HttpOnly + errores normalizados a `ApiError`. */
export const http: AxiosInstance = axios.create({ withCredentials: true });
http.interceptors.response.use(
  (res) => res,
  (error) => Promise.reject(toApiError(error)),
);

// TS resuelve `axios` como .d.cts en el web y como .d.ts en los packages (type: module): mismo runtime, tipos
// "distintos". Se adapta la instancia al tipo que esperan los clients generados.
type GeneratedAxios = ConstructorParameters<typeof AuthApi>[2];
const client = http as unknown as GeneratedAxios;
type GeneratedAgentAxios = ConstructorParameters<typeof ConversationsApi>[2];
const agentClient = http as unknown as GeneratedAgentAxios;

function createApis() {
  const app = new Configuration({ basePath: getApiBaseUrl(), baseOptions: { withCredentials: true } });
  const agent = new AgentConfiguration({ basePath: getAgentBaseUrl(), baseOptions: { withCredentials: true } });
  const appBase = app.basePath as string;
  const agentBase = agent.basePath as string;
  return {
    auth: new AuthApi(app, appBase, client),
    organizations: new OrganizationsApi(app, appBase, client),
    restaurants: new RestaurantsApi(app, appBase, client),
    platforms: new PlatformsApi(app, appBase, client),
    integrations: new IntegrationsApi(app, appBase, client),
    invitations: new InvitationsApi(app, appBase, client),
    members: new MembersApi(app, appBase, client),
    menu: new MenuApi(app, appBase, client),
    meta: new MetaApi(app, appBase, client),
    analytics: new AnalyticsApi(app, appBase, client),
    finance: new FinanceApi(app, appBase, client),
    media: new MediaApi(app, appBase, client),
    documents: new DocumentsApi(app, appBase, client),
    tenants: new TenantsApi(app, appBase, client),
    conversations: new ConversationsApi(agent, agentBase, agentClient),
    messages: new MessagesApi(agent, agentBase, agentClient),
    memories: new MemoriesApi(agent, agentBase, agentClient),
  };
}

export type Apis = ReturnType<typeof createApis>;

let apis: Apis | undefined;
/** Instancias perezosas (la URL base depende de `window`); una por navegador. */
export function getApis(): Apis {
  return (apis ??= createApis());
}
