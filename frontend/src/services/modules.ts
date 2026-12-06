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
