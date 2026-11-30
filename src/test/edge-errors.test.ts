import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { edgeFunctionErrorMessage } from "@/lib/edge-errors";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("edgeFunctionErrorMessage", () => {
  it("network failure (function not deployed, CORS preflight 404): no ctx.json crash", async () => {
    const err = new FunctionsFetchError(new TypeError("Failed to fetch"));
    await expect(edgeFunctionErrorMessage(err, "admin-users")).resolves.toMatch(
      /Impossible de joindre la fonction « admin-users »/,
    );
  });

  it("HTTP error: returns the function's own error message", async () => {
    const err = new FunctionsHttpError(json(400, { error: "Cet email est déjà utilisé" }));
    await expect(edgeFunctionErrorMessage(err, "admin-users")).resolves.toBe(
      "Cet email est déjà utilisé",
    );
  });

  it("HTTP 404: function not deployed", async () => {
    const err = new FunctionsHttpError(json(404, { message: "Requested function was not found" }));
    await expect(edgeFunctionErrorMessage(err, "admin-users")).resolves.toMatch(
      /n'est pas déployée/,
    );
  });

  it("HTTP error with a non-JSON body", async () => {
    const err = new FunctionsHttpError(new Response("boom", { status: 500 }));
    await expect(edgeFunctionErrorMessage(err, "admin-users")).resolves.toBe(
      "Erreur 500 de la fonction « admin-users ».",
    );
  });

  it("relay error", async () => {
    const err = new FunctionsRelayError(json(502, { error: "Relais indisponible" }));
    await expect(edgeFunctionErrorMessage(err, "admin-users")).resolves.toBe("Relais indisponible");
  });

  it("any other error keeps its message", async () => {
    await expect(edgeFunctionErrorMessage(new Error("autre"), "admin-users")).resolves.toBe(
      "autre",
    );
  });
});
