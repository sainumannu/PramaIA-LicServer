/**
 * Catalogo moduli delle app (da /api/config/apps) e Ruoli (gruppi di moduli, da /api/roles).
 * Un modulo è sempre legato alla sua app: app diverse usano gli stessi codici (es. "reports").
 */
import { apiClient } from './apiClient';

export interface ModuleCatalogEntry {
  code: string;
  name?: Record<string, string>;
  description?: Record<string, string>;
  [key: string]: any;
}

export interface AppConfig {
  id: string;
  name: string;
  description?: string;
  modules: string[];
  modules_catalog?: ModuleCatalogEntry[];
  /** false: elenco mai letto dall'app, quindi `modules` vuoto non vuol dire "senza moduli" */
  modules_known?: boolean;
}

export interface AppsConfigResponse {
  apps: AppConfig[];
  source: string;
}

export interface RoleModule {
  app_id: string;
  code: string;
}

export interface Role {
  id: number;
  name: string;
  description?: string | null;
  modules: RoleModule[];
  created_by?: string | null;
  updated_at?: string | null;
}

export interface RoleInput {
  name: string;
  description?: string;
  modules: RoleModule[];
}

// Record localizzato (es. {"it": "...", "en": "..."}): sceglie la lingua corrente, altrimenti
// l'italiano, altrimenti la prima disponibile. Il catalogo moduli (vedi
// C:/PramaIA-HelpDesk/docs/LICENZE_MODULI_STANDARD.md §2.1) non garantisce tutte le lingue.
export function pickLocalized(record: Record<string, string> | undefined, lang: string): string | undefined {
  if (!record) return undefined;
  return record[lang] || record.it || Object.values(record)[0];
}

export const moduleKey = (m: RoleModule) => `${m.app_id}::${m.code}`;

export const fetchApps = () => apiClient.get<AppsConfigResponse>('/api/config/apps');

export const rolesApi = {
  list: () => apiClient.get<Role[]>('/api/roles/'),
  create: (role: RoleInput) => apiClient.post<Role>('/api/roles/', role),
  update: (id: number, role: RoleInput) => apiClient.put<Role>(`/api/roles/${id}`, role),
  remove: (id: number) => apiClient.delete(`/api/roles/${id}`),
};

/**
 * Licenza non multi-app: come il backend divide i moduli scelti tra le app. Ogni codice va
 * alle app nel cui catalogo esiste (a tutte, se è in più app); il codice uguale all'id
 * dell'app è il suo modulo generico. `unknown` sono i codici che non esistono in nessuna app,
 * e il backend rifiuta la licenza. "*" non si divide.
 */
export function distributeModules(codes: string[], apps: AppConfig[]): { byApp: Record<string, string[]>; unknown: string[] } {
  const byApp: Record<string, string[]> = {};
  const known = new Set<string>();
  const wanted = codes.filter((c) => c !== '*');
  [...apps].sort((a, b) => a.id.localeCompare(b.id)).forEach((app) => {
    const own = wanted.filter((c) => c === app.id || app.modules.includes(c)).sort();
    own.forEach((c) => known.add(c));
    if (own.length > 0) byApp[app.id] = own;
  });
  return { byApp, unknown: wanted.filter((c) => !known.has(c)).sort() };
}

/** App non divisa in moduli: nessun catalogo, o solo il modulo generico (codice = id dell'app). */
export const hasNoOwnModules = (app: AppConfig | undefined): boolean =>
  !!app && app.modules.every((code) => code === app.id);

/** True se nella licenza l'app è concessa per intero, senza moduli da scegliere. */
export const isWholeApp = (app: AppConfig | undefined, codes: string[]): boolean =>
  !!app && hasNoOwnModules(app) && codes.every((code) => code === app.id);

/**
 * Limiti diversi per ogni app: alle app incluse che non hanno moduli dà il loro modulo generico,
 * invece di una lista vuota che le farebbe risultare escluse.
 */
export function withWholeAppModules<T extends { enabled?: boolean; modules: string[] }>(
  entitlements: Record<string, T>,
  apps: AppConfig[],
): Record<string, T> {
  return Object.fromEntries(Object.entries(entitlements).map(([id, ent]) => {
    const whole = ent.enabled !== false && isWholeApp(apps.find((a) => a.id === id), ent.modules);
    return [id, whole ? { ...ent, modules: [id] } : ent];
  }));
}

// LicServer è registrato sul Portal come le altre app, ma non è un'app del cliente.
const OWN_APP_ID = process.env.REACT_APP_APP_ID || 'pramaia-licserver';

/**
 * App da proporre nei ruoli: quelle senza catalogo offrono il loro modulo generico ("App intera"),
 * così entrano anche nelle licenze con gli stessi limiti per tutte le app.
 */
export function appsForRoles(apps: AppConfig[]): AppConfig[] {
  return apps
    .filter((app) => app.modules.length > 0 || app.id !== OWN_APP_ID)
    .map((app) => (app.modules.length > 0 ? app : { ...app, modules: [app.id] }));
}

/**
 * App che nella licenza restano senza moduli (non elencate, o elencate con lista vuota):
 * ricevono una lista vuota, quindi nessun modulo. Quelle disattivate a mano (`enabled: false`)
 * sono già una scelta e non compaiono.
 */
export function appsWithoutModules(
  apps: AppConfig[],
  entitlements: Record<string, { enabled?: boolean; modules?: string[] }>,
): AppConfig[] {
  return apps.filter((app) => {
    if (app.id === OWN_APP_ID) return false;
    const ent = entitlements[app.id];
    return ent?.enabled !== false && !ent?.modules?.length;
  });
}

/** Come appsWithoutModules, per una licenza non multi-app: con "*" nessuna app resta esclusa. */
export function appsExcludedByModules(codes: string[], apps: AppConfig[]): AppConfig[] {
  if (codes.includes('*')) return [];
  const { byApp } = distributeModules(codes, apps);
  return appsWithoutModules(apps, Object.fromEntries(
    Object.entries(byApp).map(([id, modules]) => [id, { modules }])
  ));
}

/** Moduli dei ruoli scelti, senza doppioni, raggruppati per app (in ordine di app_id). */
export function groupRoleModules(roles: Role[]): Record<string, string[]> {
  const grouped: Record<string, Set<string>> = {};
  roles.forEach((role) => role.modules.forEach((m) => {
    (grouped[m.app_id] ||= new Set()).add(m.code);
  }));
  return Object.fromEntries(
    Object.keys(grouped).sort().map((appId) => [appId, Array.from(grouped[appId]).sort()])
  );
}
