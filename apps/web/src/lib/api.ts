/**
 * Base URL of the REST API.
 *
 * Default is the relative `/api/v1`: in every Docker/nginx setup the web and the
 * API share one origin (http://localhost:8080), so cookies work without CORS.
 * `NEXT_PUBLIC_API_URL` is only an override (e.g. running `nx dev web` on the host
 * against an API on another origin, such as http://localhost:8100/api/v1).
 */
export const API_BASE_URL: string =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") || "/api/v1";
