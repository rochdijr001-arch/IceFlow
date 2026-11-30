import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from "@supabase/supabase-js";

/**
 * Turns a supabase.functions.invoke() error into a readable French message.
 * Only FunctionsHttpError / FunctionsRelayError carry an HTTP Response in `context`;
 * FunctionsFetchError carries the network exception (no .json()), e.g. when the function
 * is not deployed and the browser's CORS preflight fails.
 */
export async function edgeFunctionErrorMessage(error: unknown, fn: string): Promise<string> {
  if (error instanceof FunctionsHttpError || error instanceof FunctionsRelayError) {
    const res: unknown = error.context;
    if (res instanceof Response) {
      if (res.status === 404) return `La fonction « ${fn} » n'est pas déployée sur Supabase.`;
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
      return `Erreur ${res.status} de la fonction « ${fn} ».`;
    }
  }
  if (error instanceof FunctionsFetchError) {
    return `Impossible de joindre la fonction « ${fn} » : elle n'est pas déployée ou le réseau est indisponible.`;
  }
  return error instanceof Error ? error.message : String(error);
}
