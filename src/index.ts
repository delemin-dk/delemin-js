export {
  Delemin, DeleminError, DEFAULT_BASE_URL, SDK_VERSION, retryAfterMs,
  type ResponseInfo, type DeleminOptions, type OperationParams, type OperationResult, type RequestOptions, type TokenSource,
} from "./client.js";
export { OPERATIONS, API_VERSION, type OperationId, type OperationInfo } from "./operations.js";
export type { paths, operations, components } from "./schema.js";

import type { components } from "./schema.js";
/** A schema of deleminAPI's OpenAPI document by name, e.g. Schema<"get_company_response">. */
export type Schema<K extends keyof components["schemas"]> = components["schemas"][K];
