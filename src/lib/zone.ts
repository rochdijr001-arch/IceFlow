// The zone a driver is working in, kept on the phone (survives reloads) and shared by every
// driver page. The driver can change it at any time; nothing is stored on the server.
import { useSyncExternalStore } from "react";
import type { Lang } from "./i18n";
import type { PointDeVente, Zone } from "./types";

/** "" = all zones, NO_ZONE = clients without a zone, otherwise a zone id. */
export const ALL_ZONES = "";
export const NO_ZONE = "none";

const KEY = "iceflow.zone";
const listeners = new Set<() => void>();

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? ALL_ZONES;
  } catch {
    return ALL_ZONES; // private mode / storage disabled
  }
}

export function setZoneCourante(zone: string) {
  try {
    localStorage.setItem(KEY, zone);
  } catch {
    // Not persisted, but still applied for this session through the listeners
  }
  memo = zone;
  for (const l of listeners) l();
}

let memo: string | null = null;
const snapshot = () => (memo ??= read());

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab of the same phone changed the zone
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    memo = e.newValue ?? ALL_ZONES;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** [current zone, setter]; a zone that no longer exists falls back to "all zones". */
export function useZoneCourante(zones: readonly Zone[]): [string, (zone: string) => void] {
  const zone = useSyncExternalStore(subscribe, snapshot, () => ALL_ZONES);
  const valide =
    zone === ALL_ZONES ||
    zone === NO_ZONE ||
    zones.length === 0 ||
    zones.some((z) => z.id === zone);
  return [valide ? zone : ALL_ZONES, setZoneCourante];
}

export function clientsDeLaZone<T extends Pick<PointDeVente, "zoneId">>(
  clients: readonly T[],
  zone: string,
): T[] {
  if (zone === ALL_ZONES) return [...clients];
  if (zone === NO_ZONE) return clients.filter((c) => !c.zoneId);
  return clients.filter((c) => c.zoneId === zone);
}

/** Zone name in the active language (Arabic name when filled in). */
export const nomZone = (z: Pick<Zone, "nom" | "nomAr">, lang: Lang) =>
  lang === "ar" && z.nomAr.trim() ? z.nomAr : z.nom;
