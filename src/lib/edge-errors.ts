import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from "@supabase/supabase-js";
import i18n from "./i18n";

/**
 * Turns a supabase.functions.invoke() error into a readable message in the active language.
 * Only FunctionsHttpError / FunctionsRelayError carry an HTTP Response in `context`;
 * FunctionsFetchError carries the network exception (no .json()), e.g. when the function
 * is not deployed and the browser's CORS preflight fails.
 * A message returned by the function itself is passed through (translateError maps it later).
 */
export async function edgeFunctionErrorMessage(error: unknown, fn: string): Promise<string> {
  if (error instanceof FunctionsHttpError || error instanceof FunctionsRelayError) {
    const res: unknown = error.context;
    if (res instanceof Response) {
      if (res.status === 404) return i18n.t("errors.edgeNotDeployed", { fn });
      const body: unknown = await res
        .clone()
        .json()
        .catch(() => null);
      if (
        body &&
        typeof body === "object" &&
        typeof (body as { error?: unknown }).error === "string"
      ) {
        return (body as { error: string }).error;
      }
      return i18n.t("errors.edgeHttp", { status: res.status, fn });
    }
  }
  if (error instanceof FunctionsFetchError) {
    return i18n.t("errors.edgeUnreachable", { fn });
  }
  return error instanceof Error ? error.message : String(error);
}
