import React, { useState, useEffect, useCallback } from 'react';
import {
  Typography, Box, Card, CardContent, Button, TextField, IconButton,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  Paper, Chip, Dialog, DialogTitle, DialogContent, DialogActions,
  FormControl, InputLabel, Select, MenuItem, Grid, Alert, Tooltip,
  TablePagination, InputAdornment, CircularProgress, Tabs, Tab,
  Accordion, AccordionSummary, AccordionDetails, Switch, FormControlLabel,
  Divider, Checkbox,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import AddIcon from '@mui/icons-material/Add';
import DownloadIcon from '@mui/icons-material/Download';
import VisibilityIcon from '@mui/icons-material/Visibility';
import RefreshIcon from '@mui/icons-material/Refresh';
import BlockIcon from '@mui/icons-material/Block';
import VerifiedIcon from '@mui/icons-material/Verified';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import DeleteIcon from '@mui/icons-material/Delete';
import UpgradeIcon from '@mui/icons-material/Upgrade';
import { useTranslation } from 'react-i18next';
import { PramaLayout } from '../components/PramaLayout';
import { apiClient } from '../services/apiClient';
import { authGuard } from '../services/authGuard';
import KeyIcon from '@mui/icons-material/Key';
import { PageHeader } from '../components/ui';
import { FingerprintFromFile } from '../components/FingerprintFromFile';
import { ExcludedAppsDialog } from '../components/ExcludedAppsDialog';
import {
  Role, rolesApi, groupRoleModules, distributeModules, appsWithoutModules, appsExcludedByModules,
  isWholeApp, withWholeAppModules,
} from '../services/modules';

// Types
interface Customer {
  name: string;
  vat_or_cf: string;
}

interface Entitlements {
  modules: string[];
  max_users: number;
  max_instances: number;
  max_version?: string;
  max_concurrent_users?: number | null;
}

interface Environment {
  fingerprint?: string;
  deployment_type: string;
}

interface Validity {
  issued_at?: string;
  expires_at: string;
  maintenance_until?: string;
}

// Multi-app types
interface AppUserLimits {
  admin: number;
  standard: number;
  viewer: number;
}

interface AppEntitlement {
  enabled: boolean;
  modules: string[];
  users: AppUserLimits;
  max_instances: number;
  features?: Record<string, any>;
}

// Come UNLIMITED_USERS nel backend (models/license.py)
const UNLIMITED_USERS = 999999;
const formatMaxUsers = (n: number): string => (n >= UNLIMITED_USERS ? '∞' : String(n));

// Stessi nomi dello schema GlobalLimits del backend, che scarta in silenzio i campi sconosciuti
interface GlobalLimits {
  max_total_users?: number | null;
  max_concurrent_sessions?: number | null;
  max_tenants?: number | null;
  max_api_calls_per_day?: number | null;
}

interface License {
  license_id: string;
  customer: Customer;
  entitlements: Entitlements;
  environment: Environment;
  validity: Validity;
  status: string;
  tenant_id?: string;
  apps_entitlements?: Record<string, AppEntitlement>;
  global_limits?: GlobalLimits;
  modules_by_app?: Record<string, string[]> | null;
  revoked_at?: string | null;
  revoked_by?: string | null;
  revocation_reason?: string | null;
  replaces_license_id?: string | null;
  replaced_by_license_id?: string | null;
}

interface LicenseListResponse {
  licenses: License[];
  total: number;
}

interface CustomerOption {
  customer_id: string;
  name: string;
  vat_or_cf: string;
}

interface SignedLicenseResponse {
  success: boolean;
  message: string;
  signed_license: any;
  filename: string;
}

interface VerifyResponse {
  valid: boolean;
  message: string;
  license_id?: string;
  customer_name?: string;
  expires_at?: string;
}

// Richieste di attivazione importate dal file del Portal
// (vedi C:/PramaIA-HelpDesk/docs/LICENZE_MODULI_STANDARD.md §3)
interface ActivationRequestModuleCatalogEntry {
  code: string;
  name?: Record<string, string>;
  description?: Record<string, string>;
  [key: string]: any;
}

interface ActivationRequestItem {
  request_id: string;
  customer_name: string;
  customer_vat_or_cf: string;
  customer_email?: string;
  status: string;
  requested_at: string;
  processed_at?: string;
  issued_license_id?: string;
  app_id?: string;
  app_name?: string;
  app_version?: string;
  fingerprint?: string;
  deployment_type?: string;
  requested_modules?: string[];
  requested_max_users?: number;
  modules_catalog?: ActivationRequestModuleCatalogEntry[];
  umbrella_module?: string;
  source?: string;
  notes?: string;
}

interface ActivationRequestListResponse {
  requests: ActivationRequestItem[];
  total: number;
}

interface ImportActivationRequestsResponse {
  success: boolean;
  import_batch_id: string;
  imported: { request_id: string; app_id: string; app_name?: string; status: string }[];
  message: string;
}

const REQUEST_STATUS_COLORS: Record<string, 'success' | 'warning' | 'error' | 'default'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'error',
};

const STATUS_COLORS: Record<string, 'success' | 'warning' | 'error' | 'info' | 'default'> = {
  active: 'success',
  pending: 'warning',
  expired: 'error',
  revoked: 'error',
  deactivated: 'default',
  suspended: 'warning',
  superseded: 'default',
};

// Stati da cui si può aggiornare o revocare una licenza (come nel backend)
const UPDATABLE_STATUSES = ['active', 'expired', 'suspended'];
// Licenze il cui file firmato non si scarica più (il backend risponde 409)
const NOT_DISTRIBUTABLE_STATUSES = ['revoked', 'superseded'];

// Type for apps loaded from backend
interface AppConfig {
  id: string;
  name: string;
  description?: string;
  modules: string[];
  modules_known?: boolean;
  modules_catalog?: ActivationRequestModuleCatalogEntry[];
}

interface AppsConfigResponse {
  apps: AppConfig[];
  source: string;
}

// Record localizzato (es. {"it": "...", "en": "..."}): sceglie la lingua corrente, altrimenti
// l'italiano, altrimenti la prima disponibile. Il catalogo moduli arriva dalla richiesta importata
// (vedi C:/PramaIA-HelpDesk/docs/LICENZE_MODULI_STANDARD.md §2.1) e non garantisce tutte le lingue.
function pickLocalized(record: Record<string, string> | undefined, lang: string): string | undefined {
  if (!record) return undefined;
  return record[lang] || record.it || Object.values(record)[0];
}

const LicensesPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const user = authGuard.getCurrentUser();
  const isAdmin = user?.is_admin;
  
  // State
  const [licenses, setLicenses] = useState<License[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [total, setTotal] = useState(0);
  
  // Dialog states
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [confirmExcludedOpen, setConfirmExcludedOpen] = useState(false);
  const [viewDialogOpen, setViewDialogOpen] = useState(false);
  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);
  const [selectedLicense, setSelectedLicense] = useState<License | null>(null);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  
  // Create form state
  const [newLicense, setNewLicense] = useState({
    customer_name: '',
    customer_vat: '',
    modules: [] as string[],
    max_users: 10,
    max_instances: 1,
    max_version: '999.x',
    max_concurrent_users: '',
    deployment_type: 'on_prem',
    fingerprint: '',
    expires_at: '',
    maintenance_until: '',
  });
  
  // Ruoli (gruppi di moduli, pagina /roles): in modalità non multi-app la licenza abilita
  // i moduli dei ruoli scelti più gli eventuali moduli aggiuntivi (newLicense.modules,
  // precompilati da una richiesta importata).
  // "Aggiorna licenza": licenza che verrà sostituita da quella emessa dal dialog
  const [replacingLicense, setReplacingLicense] = useState<License | null>(null);
  // Ultima licenza emessa, per offrire subito il download del file firmato
  const [lastIssuedId, setLastIssuedId] = useState<string | null>(null);
  // Revoca
  const [revokeTarget, setRevokeTarget] = useState<License | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  const [roles, setRoles] = useState<Role[]>([]);
  const [selectedRoleIds, setSelectedRoleIds] = useState<number[]>([]);

  // Multi-app state
  const [useMultiApp, setUseMultiApp] = useState(false);
  const [appsEntitlements, setAppsEntitlements] = useState<Record<string, AppEntitlement>>({});
  const [globalLimits, setGlobalLimits] = useState<GlobalLimits>({});
  
  // Verify state
  const [verifyFile, setVerifyFile] = useState<File | null>(null);
  const [verifyResult, setVerifyResult] = useState<VerifyResponse | null>(null);
  const [verifying, setVerifying] = useState(false);
  
  // Tab state
  const [activeTab, setActiveTab] = useState(0);
  
  // Apps config (loaded from backend)
  const [availableApps, setAvailableApps] = useState<AppConfig[]>([]);
  const [modulesOptions, setModulesOptions] = useState<string[]>([]);
  // Nome e descrizione dei moduli, dal catalogo della richiesta importata (se disponibile):
  // mostrati accanto al codice nel menu "Moduli", così l'operatore non sceglie sul solo codice.
  const [moduleCatalogInfo, setModuleCatalogInfo] = useState<Record<string, ActivationRequestModuleCatalogEntry>>({});
  const [appsLoading, setAppsLoading] = useState(true);
  const [appsError, setAppsError] = useState<string | null>(null);

  // Activation requests (importate dal file del Portal)
  const [activationRequests, setActivationRequests] = useState<ActivationRequestItem[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [importingRequest, setImportingRequest] = useState(false);

  // Load apps configuration from backend
  const loadAppsConfig = useCallback(async () => {
    setAppsLoading(true);
    setAppsError(null);
    try {
      const data = await apiClient.get<AppsConfigResponse>('/api/config/apps');
      setAvailableApps(data.apps);
      
      // Collect all unique modules from all apps
      const allModules = new Set<string>();
      const catalogInfo: Record<string, ActivationRequestModuleCatalogEntry> = {};
      data.apps.forEach(app => {
        app.modules.forEach(m => allModules.add(m));
        (app.modules_catalog || []).forEach(entry => { catalogInfo[entry.code] = entry; });
      });
      setModulesOptions(Array.from(allModules).sort());
      setModuleCatalogInfo((prev) => ({ ...catalogInfo, ...prev }));
    } catch (err) {
      console.error('Failed to load apps config:', err);
      // Nessuna app inventata: una licenza firmata per un'app inesistente sarebbe un danno silenzioso.
      setAvailableApps([]);
      setAppsError(t('licenses.appsConfigError'));
      setModulesOptions(['chat', 'documents', 'analysis']);
    } finally {
      setAppsLoading(false);
    }
  }, []);

  // Load licenses
  const loadLicenses = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.append('status', statusFilter);
      params.append('limit', rowsPerPage.toString());
      params.append('offset', (page * rowsPerPage).toString());
      
      const url = `/api/licenses/${params.toString() ? '?' + params.toString() : ''}`;
      const data = await apiClient.get<LicenseListResponse>(url);
      
      // Filter by search on client side (for now)
      let filtered = data.licenses;
      if (search) {
        const s = search.toLowerCase();
        filtered = filtered.filter(l => 
          l.license_id.toLowerCase().includes(s) ||
          l.customer.name.toLowerCase().includes(s) ||
          l.customer.vat_or_cf.toLowerCase().includes(s)
        );
      }
      
      setLicenses(filtered);
      setTotal(data.total);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page, rowsPerPage, search]);

  // Load customers for dropdown
  const loadCustomers = async () => {
    try {
      const data = await apiClient.get<CustomerOption[]>('/api/customers/all');
      setCustomers(data);
    } catch (err) {
      console.error('Failed to load customers', err);
    }
  };

  // Load activation requests (solo Admin: l'endpoint richiede require_admin)
  const loadActivationRequests = useCallback(async () => {
    setLoadingRequests(true);
    setRequestsError(null);
    try {
      const data = await apiClient.get<ActivationRequestListResponse>('/api/licenses/activation-requests?limit=100');
      setActivationRequests(data.requests || []);
    } catch (err: any) {
      console.error('Failed to load activation requests:', err);
      setRequestsError(err.message || t('licenses.requests.loadFailed'));
    } finally {
      setLoadingRequests(false);
    }
  }, []);

  useEffect(() => {
    loadLicenses();
    loadAppsConfig();
    if (isAdmin) loadActivationRequests();
  }, [loadLicenses, loadAppsConfig, loadActivationRequests, isAdmin]);

  useEffect(() => {
    if (createDialogOpen) {
      loadCustomers();
      rolesApi.list().then(setRoles).catch((err) => console.error('Failed to load roles:', err));
    }
  }, [createDialogOpen]);

  const selectedRoles = roles.filter((r) => selectedRoleIds.includes(r.id));
  const roleModulesByApp = groupRoleModules(selectedRoles);
  const appDisplayName = (appId: string) => availableApps.find((a) => a.id === appId)?.name || appId;
  // Moduli scelti: ruoli + aggiuntivi. Il backend li divide tra le app che li hanno nel catalogo.
  const effectiveModules = Array.from(new Set([
    ...Object.values(roleModulesByApp).flat(),
    ...newLicense.modules,
  ])).sort();
  const moduleDistribution = distributeModules(effectiveModules, availableApps);
  const isMultiAppLicense = useMultiApp && Object.keys(appsEntitlements).length > 0;
  const entitlementsToIssue = withWholeAppModules(appsEntitlements, availableApps);
  // App che riceverebbero una lista vuota di moduli: si conferma prima di firmare
  const excludedApps = isMultiAppLicense
    ? appsWithoutModules(availableApps, entitlementsToIssue)
    : appsExcludedByModules(effectiveModules, availableApps);

  // Handlers
  const requestCreateLicense = () => {
    if (excludedApps.length > 0) setConfirmExcludedOpen(true);
    else handleCreateLicense();
  };

  const handleCreateLicense = async () => {
    try {
      const payload: any = {
        customer: {
          name: newLicense.customer_name,
          vat_or_cf: newLicense.customer_vat,
        },
        environment: {
          deployment_type: newLicense.deployment_type,
          fingerprint: newLicense.fingerprint || undefined,
        },
        validity: {
          expires_at: newLicense.expires_at,
          // Il Portal rifiuta le licenze senza fine manutenzione: se vuota coincide con la scadenza
          maintenance_until: newLicense.maintenance_until || newLicense.expires_at,
        },
      };
      const concurrent = parseInt(newLicense.max_concurrent_users, 10);
      
      // Add multi-app entitlements if enabled, otherwise use legacy entitlements
      if (isMultiAppLicense) {
        payload.apps_entitlements = entitlementsToIssue;
        // Solo i limiti impostati: assente = nessun limite
        const limits = Object.fromEntries(Object.entries(globalLimits).filter(([, v]) => Number(v) >= 1));
        if (Object.keys(limits).length > 0) payload.global_limits = limits;
        // Legacy entitlements: calcola totale dagli app entitlements
        let totalUsers = 0;
        let totalInstances = 0;
        Object.values(appsEntitlements).forEach((ent: any) => {
          if (ent.users) {
            // -1 = illimitato: non si somma, il totale illimitato lo calcola il backend
            totalUsers += [ent.users.admin, ent.users.standard, ent.users.viewer]
              .reduce((sum, n) => sum + Math.max(0, n || 0), 0);
          }
          totalInstances += ent.max_instances || 1;
        });
        payload.entitlements = {
          modules: [],
          max_users: totalUsers || 1,
          max_instances: totalInstances || 1,
          max_version: newLicense.max_version.trim(),
        };
      } else {
        payload.entitlements = {
          modules: effectiveModules,
          max_users: newLicense.max_users,
          max_instances: newLicense.max_instances,
          max_version: newLicense.max_version.trim(),
          ...(concurrent >= 1 ? { max_concurrent_users: concurrent } : {}),
        };
      }
      
      const endpoint = replacingLicense
        ? `/api/licenses/${encodeURIComponent(replacingLicense.license_id)}/replace`
        : '/api/licenses/issue-license';
      const result = await apiClient.post<{ license: License }>(endpoint, payload);
      const newId = result.license.license_id;
      setSuccess(replacingLicense
        ? t('licenses.replace.success', { newId, oldId: replacingLicense.license_id })
        : t('licenses.createdSuccess'));
      setLastIssuedId(newId);
      setCreateDialogOpen(false);
      resetCreateForm();
      loadLicenses();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const resetCreateForm = () => {
    setReplacingLicense(null);
    setNewLicense({
      customer_name: '',
      customer_vat: '',
      modules: [],
      max_users: 10,
      max_instances: 1,
      max_version: '999.x',
      max_concurrent_users: '',
      deployment_type: 'on_prem',
      fingerprint: '',
      expires_at: '',
      maintenance_until: '',
    });
    setUseMultiApp(false);
    setSelectedRoleIds([]);
    setAppsEntitlements({});
    setGlobalLimits({});
  };

  const closeCreateDialog = () => {
    setCreateDialogOpen(false);
    // I dati precompilati da "Aggiorna" non devono restare per una nuova licenza
    if (replacingLicense) resetCreateForm();
  };

  // "Aggiorna licenza": apre il dialog di creazione con i dati della licenza. Si emette una
  // licenza nuova (nuovo ID) e la vecchia viene segnata come sostituita.
  const handleOpenReplace = (license: License) => {
    const multi = !!license.apps_entitlements && Object.keys(license.apps_entitlements).length > 0;
    setReplacingLicense(license);
    setNewLicense({
      customer_name: license.customer.name,
      customer_vat: license.customer.vat_or_cf,
      modules: multi ? [] : [...license.entitlements.modules],
      max_users: license.entitlements.max_users,
      max_instances: license.entitlements.max_instances,
      max_version: license.entitlements.max_version || '999.x',
      max_concurrent_users: license.entitlements.max_concurrent_users ? String(license.entitlements.max_concurrent_users) : '',
      deployment_type: license.environment.deployment_type || 'on_prem',
      fingerprint: license.environment.fingerprint || '',
      expires_at: license.validity.expires_at || '',
      maintenance_until: license.validity.maintenance_until || '',
    });
    setSelectedRoleIds([]);
    setUseMultiApp(multi);
    setAppsEntitlements(multi ? JSON.parse(JSON.stringify(license.apps_entitlements)) : {});
    setGlobalLimits({ ...license.global_limits });
    setCreateDialogOpen(true);
  };

  const handleRevoke = async () => {
    if (!revokeTarget || !revokeReason.trim()) return;
    setRevoking(true);
    try {
      await apiClient.post('/api/licenses/revoke', { license_id: revokeTarget.license_id, reason: revokeReason.trim() });
      setSuccess(t('licenses.revoke.success', { id: revokeTarget.license_id }));
      setLastIssuedId(null);
      setRevokeTarget(null);
      setRevokeReason('');
      loadLicenses();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRevoking(false);
    }
  };

  const statusLabel = (status?: string) =>
    status ? t(`licenses.statusLabels.${status}`, { defaultValue: status }) : '';

  // Multi-app helpers
  // Moduli del catalogo dell'app (letto dall'app stessa tramite /api/config/apps)
  const appCatalogModules = (appId: string): string[] =>
    availableApps.find((a) => a.id === appId)?.modules || [];

  // Moduli di un'app nei dettagli della licenza. Lista vuota = nessun modulo, non "tutti"
  const entitlementModulesLabel = (appId: string, codes: string[]): string => {
    if (codes.length === 0) return t('licenses.view.noModules');
    if (codes.includes('*')) return t('licenses.view.allModules');
    if (isWholeApp(availableApps.find((a) => a.id === appId), codes)) return t('licenses.create.wholeApp');
    return codes.join(', ');
  };

  // Un'app spuntata parte con tutti i suoi moduli: di solito si toglie qualcosa, non si aggiunge
  const newAppEntitlement = (appId: string): AppEntitlement => ({
    enabled: true,
    modules: [...appCatalogModules(appId)],
    users: { admin: 1, standard: 5, viewer: 10 },
    max_instances: 1,
  });

  const toggleAppEntitlement = (appId: string, checked: boolean) => {
    setAppsEntitlements((prev) => {
      const updated = { ...prev };
      if (checked) {
        if (!updated[appId]) updated[appId] = newAppEntitlement(appId);
      } else {
        delete updated[appId];
      }
      return updated;
    });
  };

  // "Tutte le app": aggiunge quelle mancanti (con tutti i moduli), lascia com'erano le altre
  const toggleAllAppEntitlements = (checked: boolean) => {
    setAppsEntitlements((prev) => {
      if (!checked) return {};
      const updated = { ...prev };
      availableApps.forEach((app) => {
        if (!updated[app.id]) updated[app.id] = newAppEntitlement(app.id);
      });
      return updated;
    });
  };

  // Copia i limiti utenti per ruolo e le istanze di un'app su tutte le app spuntate
  const applyLimitsToAllApps = (sourceAppId: string) => {
    setAppsEntitlements((prev) => {
      const source = prev[sourceAppId];
      if (!source) return prev;
      const updated: Record<string, AppEntitlement> = {};
      Object.entries(prev).forEach(([id, ent]: [string, AppEntitlement]) => {
        updated[id] = { ...ent, users: { ...source.users }, max_instances: source.max_instances };
      });
      return updated;
    });
  };

  const toggleAppModule = (appId: string, code: string, checked: boolean) => {
    setAppsEntitlements((prev) => {
      const current = prev[appId]?.modules || [];
      const modules = checked ? Array.from(new Set([...current, code])) : current.filter((m) => m !== code);
      return { ...prev, [appId]: { ...prev[appId], modules } };
    });
  };

  const setAllAppModules = (appId: string, codes: string[], checked: boolean) => {
    setAppsEntitlements((prev) => ({
      ...prev,
      [appId]: { ...prev[appId], modules: checked ? [...codes] : [] },
    }));
  };

  const updateAppEntitlement = (appId: string, field: string, value: any) => {
    setAppsEntitlements({
      ...appsEntitlements,
      [appId]: {
        ...appsEntitlements[appId],
        [field]: value,
      },
    });
  };

  const updateAppUserLimit = (appId: string, role: string, value: number) => {
    setAppsEntitlements({
      ...appsEntitlements,
      [appId]: {
        ...appsEntitlements[appId],
        users: {
          ...appsEntitlements[appId].users,
          [role]: value,
        },
      },
    });
  };

  const handleDownloadLicense = async (licenseId: string) => {
    try {
      await apiClient.downloadJson(
        `/api/license-files/${licenseId}/download`,
        `${licenseId}.lic.json`
      );
      setSuccess(t('licenses.downloadedSuccess', { id: licenseId }));
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteLicense = async (licenseId: string) => {
    if (!window.confirm(t('licenses.confirmDelete', { id: licenseId }))) {
      return;
    }
    
    try {
      await apiClient.delete(`/api/licenses/${licenseId}`);
      setSuccess(t('licenses.deletedSuccess', { id: licenseId }));
      loadLicenses();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleViewLicense = (license: License) => {
    setSelectedLicense(license);
    setViewDialogOpen(true);
  };

  const handleVerifyFile = async () => {
    if (!verifyFile) return;
    
    setVerifying(true);
    setVerifyResult(null);
    
    try {
      const content = await verifyFile.text();
      const signedLicense = JSON.parse(content);
      
      const result = await apiClient.post<VerifyResponse>('/api/license-files/verify', {
        signed_license: signedLicense,
      });
      
      setVerifyResult(result);
    } catch (err: any) {
      setVerifyResult({
        valid: false,
        message: err.message || t('licenses.verify.errorGeneric'),
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleImportRequestFile = async (file: File) => {
    setImportingRequest(true);
    setRequestsError(null);
    try {
      const content = await file.text();
      let payload: any;
      try {
        payload = JSON.parse(content);
      } catch {
        throw new Error(t('licenses.requests.invalidJson'));
      }
      const result = await apiClient.post<ImportActivationRequestsResponse>(
        '/api/licenses/activation-requests/import',
        payload
      );
      setSuccess(result.message);
      await loadActivationRequests();
    } catch (err: any) {
      setRequestsError(err.message || t('licenses.requests.importFailed'));
    } finally {
      setImportingRequest(false);
    }
  };

  // Precompila il dialog di creazione con i dati della richiesta (cliente, fingerprint,
  // moduli richiesti filtrati sul catalogo dell'app). L'operatore personalizza il resto
  // nel dialog esistente, inclusa la modalità Multi-App se serve.
  const handleUseActivationRequest = (req: ActivationRequestItem) => {
    const catalogCodes = (req.modules_catalog || []).map((m) => m.code);
    if (catalogCodes.length > 0) {
      setModulesOptions((prev) => Array.from(new Set([...prev, ...catalogCodes])).sort());
      setModuleCatalogInfo((prev) => {
        const updated = { ...prev };
        (req.modules_catalog || []).forEach((entry) => { updated[entry.code] = entry; });
        return updated;
      });
    }
    const preselected = (req.requested_modules || []).filter(
      (m) => catalogCodes.length === 0 || catalogCodes.includes(m)
    );
    setNewLicense((prev) => ({
      ...prev,
      customer_name: req.customer_name,
      customer_vat: req.customer_vat_or_cf,
      modules: preselected,
      max_users: req.requested_max_users || prev.max_users,
      deployment_type: req.deployment_type || prev.deployment_type,
      fingerprint: req.fingerprint || '',
    }));
    setUseMultiApp(false);
    setSelectedRoleIds([]);
    setCreateDialogOpen(true);
  };

  const handleCustomerSelect = (customerId: string) => {
    const customer = customers.find((c: CustomerOption) => c.customer_id === customerId);
    if (customer) {
      setNewLicense((prev: typeof newLicense) => ({
        ...prev,
        customer_name: customer.name,
        customer_vat: customer.vat_or_cf,
      }));
    }
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '-';
    return new Date(dateStr).toLocaleDateString('it-IT');
  };

  // Voce del menu "Moduli": codice + nome/descrizione dal catalogo, se noti (catalogo letto
  // dalle app tramite /api/config/apps, o richiesta importata). Senza catalogo resta il solo codice.
  const renderModuleOption = (code: string, appId?: string) => {
    // Con l'app nota usa il suo catalogo: app diverse hanno codici uguali (es. "reports")
    const appEntry = appId ? availableApps.find((a) => a.id === appId)?.modules_catalog?.find((e) => e.code === code) : undefined;
    const entry = appEntry || moduleCatalogInfo[code];
    const name = pickLocalized(entry?.name, i18n.language);
    const description = pickLocalized(entry?.description, i18n.language);
    if (!name && !description) return code;
    return (
      <Box>
        <Typography variant="body2" component="span">
          <strong>{code}</strong>{name ? ` — ${name}` : ''}
        </Typography>
        {description && (
          <Typography variant="caption" color="text.secondary" display="block">
            {description}
          </Typography>
        )}
      </Box>
    );
  };

  return (
    <PramaLayout pageTitle={t('licenses.pageTitle')}>
      <PageHeader icon={KeyIcon} title={t('licenses.pageTitle')} />
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {success && (
        <Alert
          severity="success"
          sx={{ mb: 2 }}
          onClose={() => { setSuccess(null); setLastIssuedId(null); }}
          action={lastIssuedId ? (
            <Button color="inherit" size="small" startIcon={<DownloadIcon />} onClick={() => handleDownloadLicense(lastIssuedId)}>
              {t('licenses.replace.downloadNew')}
            </Button>
          ) : undefined}
        >
          {success}
        </Alert>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onChange={(_, v) => setActiveTab(v)} sx={{ mb: 3 }}>
        <Tab label={t('licenses.tabs.list')} />
        <Tab label={t('licenses.tabs.verify')} />
        {isAdmin && <Tab label={t('licenses.tabs.requests')} />}
      </Tabs>

      {/* Tab: License List */}
      {activeTab === 0 && (
        <>
          {/* Toolbar */}
          <Box sx={{ display: 'flex', gap: 2, mb: 3, flexWrap: 'wrap' }}>
            <TextField
              placeholder={t('licenses.toolbar.search')}
              size="small"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon />
                  </InputAdornment>
                ),
              }}
              sx={{ minWidth: 280 }}
            />
            
            <FormControl size="small" sx={{ minWidth: 150 }}>
              <InputLabel>{t('licenses.toolbar.statusLabel')}</InputLabel>
              <Select
                value={statusFilter}
                label={t('licenses.toolbar.statusLabel')}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <MenuItem value="">{t('common.all')}</MenuItem>
                <MenuItem value="active">{t('licenses.toolbar.statusActive')}</MenuItem>
                <MenuItem value="pending">{t('licenses.toolbar.statusPending')}</MenuItem>
                <MenuItem value="expired">{t('licenses.toolbar.statusExpired')}</MenuItem>
                <MenuItem value="revoked">{t('licenses.toolbar.statusRevoked')}</MenuItem>
                <MenuItem value="suspended">{t('licenses.toolbar.statusSuspended')}</MenuItem>
                <MenuItem value="superseded">{t('licenses.statusLabels.superseded')}</MenuItem>
              </Select>
            </FormControl>
            
            <Box sx={{ flex: 1 }} />
            
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              onClick={() => loadLicenses()}
            >
              {t('common.refresh')}
            </Button>
            
            {isAdmin && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => { if (replacingLicense) resetCreateForm(); setCreateDialogOpen(true); }}
              >
                {t('licenses.toolbar.newLicense')}
              </Button>
            )}
          </Box>

          {/* Table */}
          <TableContainer component={Paper}>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>{t('licenses.table.licenseId')}</TableCell>
                  <TableCell>{t('licenses.table.customer')}</TableCell>
                  <TableCell>{t('licenses.table.vatOrCf')}</TableCell>
                  <TableCell>{t('licenses.table.modules')}</TableCell>
                  <TableCell>{t('licenses.table.usersInstances')}</TableCell>
                  <TableCell>{t('licenses.table.expiry')}</TableCell>
                  <TableCell>{t('licenses.table.status')}</TableCell>
                  <TableCell align="right">{t('licenses.table.actions')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell component="td" {...{ colSpan: 8 }} align="center" sx={{ py: 4 }}>
                      <CircularProgress size={32} />
                    </TableCell>
                  </TableRow>
                ) : licenses.length === 0 ? (
                  <TableRow>
                    <TableCell component="td" {...{ colSpan: 8 }} align="center" sx={{ py: 4 }}>
                      <Typography color="text.secondary">{t('licenses.table.empty')}</Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  licenses.map((license) => (
                    <TableRow key={license.license_id} hover>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          {license.license_id}
                        </Typography>
                      </TableCell>
                      <TableCell>{license.customer.name}</TableCell>
                      <TableCell>{license.customer.vat_or_cf}</TableCell>
                      <TableCell>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                          {license.entitlements.modules.slice(0, 3).map((m) => (
                            <Chip key={m} label={m} size="small" variant="outlined" />
                          ))}
                          {license.entitlements.modules.length > 3 && (
                            <Chip
                              label={`+${license.entitlements.modules.length - 3}`}
                              size="small"
                              variant="outlined"
                            />
                          )}
                        </Box>
                      </TableCell>
                      <TableCell>
                        {formatMaxUsers(license.entitlements.max_users)} / {license.entitlements.max_instances}
                      </TableCell>
                      <TableCell>{formatDate(license.validity.expires_at)}</TableCell>
                      <TableCell>
                        <Tooltip title={
                          license.status === 'superseded' && license.replaced_by_license_id
                            ? t('licenses.replace.replacedBy', { id: license.replaced_by_license_id })
                            : license.status === 'revoked' && license.revocation_reason
                              ? t('licenses.revoke.reasonShort', { reason: license.revocation_reason })
                              : ''
                        }>
                          <Chip
                            label={statusLabel(license.status)}
                            size="small"
                            color={STATUS_COLORS[license.status] || 'default'}
                          />
                        </Tooltip>
                      </TableCell>
                      <TableCell align="right">
                        <Tooltip title={t('licenses.table.view')}>
                          <IconButton size="small" onClick={() => handleViewLicense(license)}>
                            <VisibilityIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title={NOT_DISTRIBUTABLE_STATUSES.includes(license.status)
                          ? t('licenses.table.downloadBlocked')
                          : t('licenses.table.downloadSigned')}>
                          <span>
                            <IconButton
                              size="small"
                              disabled={NOT_DISTRIBUTABLE_STATUSES.includes(license.status)}
                              onClick={() => handleDownloadLicense(license.license_id)}
                            >
                              <DownloadIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                        {isAdmin && UPDATABLE_STATUSES.includes(license.status) && (
                          <>
                            <Tooltip title={t('licenses.table.update')}>
                              <IconButton size="small" color="primary" onClick={() => handleOpenReplace(license)}>
                                <UpgradeIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title={t('licenses.table.revoke')}>
                              <IconButton size="small" color="warning" onClick={() => { setRevokeTarget(license); setRevokeReason(''); }}>
                                <BlockIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </>
                        )}
                        {isAdmin && (
                          <Tooltip title={t('licenses.table.delete')}>
                            <IconButton
                              size="small"
                              color="error"
                              onClick={() => handleDeleteLicense(license.license_id)}
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            <TablePagination
              component="div"
              count={total}
              page={page}
              onPageChange={(_, p) => setPage(p)}
              rowsPerPage={rowsPerPage}
              onRowsPerPageChange={(e) => {
                setRowsPerPage(parseInt(e.target.value, 10));
                setPage(0);
              }}
              labelRowsPerPage={t('licenses.table.rowsPerPage')}
            />
          </TableContainer>
        </>
      )}

      {/* Tab: Verify File */}
      {activeTab === 1 && (
        <Card sx={{ maxWidth: 600 }}>
          <CardContent>
            <Typography variant="h6" gutterBottom>
              {t('licenses.verify.title')}
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
              {t('licenses.verify.subtitle')}
            </Typography>
            
            <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', mb: 3 }}>
              <Button variant="outlined" component="label">
                {t('licenses.verify.selectFile')}
                <input
                  type="file"
                  hidden
                  accept=".json,.lic.json"
                  onChange={(e) => {
                    setVerifyFile(e.target.files?.[0] || null);
                    setVerifyResult(null);
                  }}
                />
              </Button>
              {verifyFile && (
                <Typography variant="body2" color="text.secondary">
                  {verifyFile.name}
                </Typography>
              )}
            </Box>
            
            <Button
              variant="contained"
              onClick={handleVerifyFile}
              disabled={!verifyFile || verifying}
              startIcon={verifying ? <CircularProgress size={16} /> : <VerifiedIcon />}
            >
              {t('licenses.verify.verifyButton')}
            </Button>
            
            {verifyResult && (
              <Alert
                severity={verifyResult.valid ? 'success' : 'error'}
                sx={{ mt: 3 }}
                icon={verifyResult.valid ? <VerifiedIcon /> : <BlockIcon />}
              >
                <Typography fontWeight={600}>
                  {verifyResult.valid ? t('licenses.verify.valid') : t('licenses.verify.invalid')}
                </Typography>
                <Typography variant="body2">{verifyResult.message}</Typography>
                {verifyResult.valid && verifyResult.license_id && (
                  <Box sx={{ mt: 1 }}>
                    <Typography variant="body2">
                      <strong>{t('licenses.verify.id')}</strong> {verifyResult.license_id}
                    </Typography>
                    <Typography variant="body2">
                      <strong>{t('licenses.verify.customer')}</strong> {verifyResult.customer_name}
                    </Typography>
                    <Typography variant="body2">
                      <strong>{t('licenses.verify.expiry')}</strong> {formatDate(verifyResult.expires_at)}
                    </Typography>
                  </Box>
                )}
              </Alert>
            )}
          </CardContent>
        </Card>
      )}

      {/* Tab: Activation Requests (importate dal file del Portal) */}
      {isAdmin && activeTab === 2 && (
        <Card>
          <CardContent>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1, flexWrap: 'wrap', gap: 2 }}>
              <Box>
                <Typography variant="h6">{t('licenses.requests.title')}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {t('licenses.requests.subtitle')}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button
                  variant="contained"
                  component="label"
                  disabled={importingRequest}
                  startIcon={importingRequest ? <CircularProgress size={16} /> : <AddIcon />}
                >
                  {t('licenses.requests.importButton')}
                  <input
                    type="file"
                    hidden
                    accept=".json"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) handleImportRequestFile(file);
                    }}
                  />
                </Button>
                <Tooltip title={t('licenses.requests.reload')}>
                  <IconButton onClick={loadActivationRequests} disabled={loadingRequests}>
                    <RefreshIcon />
                  </IconButton>
                </Tooltip>
              </Box>
            </Box>

            {requestsError && (
              <Alert severity="error" sx={{ mb: 2 }} onClose={() => setRequestsError(null)}>
                {requestsError}
              </Alert>
            )}

            <TableContainer component={Paper} variant="outlined" sx={{ mt: 2 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('licenses.requests.table.date')}</TableCell>
                    <TableCell>{t('licenses.requests.table.customer')}</TableCell>
                    <TableCell>{t('licenses.requests.table.app')}</TableCell>
                    <TableCell>{t('licenses.requests.table.requestedModules')}</TableCell>
                    <TableCell>{t('licenses.requests.table.maxUsers')}</TableCell>
                    <TableCell>{t('licenses.requests.table.status')}</TableCell>
                    <TableCell align="right">{t('licenses.requests.table.actions')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {loadingRequests ? (
                    <TableRow>
                      <TableCell component="td" {...{ colSpan: 7 }} align="center" sx={{ py: 4 }}>
                        <CircularProgress size={24} />
                      </TableCell>
                    </TableRow>
                  ) : activationRequests.length === 0 ? (
                    <TableRow>
                      <TableCell component="td" {...{ colSpan: 7 }} align="center" sx={{ py: 4 }}>
                        <Typography color="text.secondary">{t('licenses.requests.table.empty')}</Typography>
                      </TableCell>
                    </TableRow>
                  ) : (
                    activationRequests.map((req) => (
                      <TableRow key={req.request_id} hover>
                        <TableCell>{formatDate(req.requested_at)}</TableCell>
                        <TableCell>
                          <Typography variant="body2">{req.customer_name}</Typography>
                          <Typography variant="caption" color="text.secondary">{req.customer_vat_or_cf}</Typography>
                        </TableCell>
                        <TableCell>{req.app_name || req.app_id || '-'}</TableCell>
                        <TableCell>
                          {req.requested_modules && req.requested_modules.length > 0
                            ? req.requested_modules.join(', ')
                            : <Typography variant="caption" color="text.secondary">{t('licenses.requests.table.noneSpecified')}</Typography>}
                        </TableCell>
                        <TableCell>{req.requested_max_users ?? '-'}</TableCell>
                        <TableCell>
                          <Chip
                            label={req.status}
                            size="small"
                            color={REQUEST_STATUS_COLORS[req.status] || 'default'}
                          />
                        </TableCell>
                        <TableCell align="right">
                          {req.status === 'pending' && (
                            <Button size="small" onClick={() => handleUseActivationRequest(req)}>
                              {t('licenses.requests.useForNewLicense')}
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      )}

      {/* Create License Dialog */}
      <Dialog open={createDialogOpen} onClose={closeCreateDialog} maxWidth="md" fullWidth>
        <DialogTitle>
          {replacingLicense ? t('licenses.replace.title', { id: replacingLicense.license_id }) : t('licenses.create.title')}
        </DialogTitle>
        <DialogContent>
          {replacingLicense && (
            <Alert severity="info" sx={{ mt: 1 }}>
              {t('licenses.replace.info', { id: replacingLicense.license_id })}
            </Alert>
          )}
          <Grid container spacing={2} sx={{ mt: 1 }}>
            {/* Customer Selection */}
            <Grid item xs={12}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('licenses.create.customerSection')}</Typography>
            </Grid>
            <Grid item xs={12} md={6}>
              <FormControl fullWidth size="small">
                <InputLabel>{t('licenses.create.selectExistingCustomer')}</InputLabel>
                <Select
                  label={t('licenses.create.selectExistingCustomer')}
                  onChange={(e) => handleCustomerSelect(e.target.value as string)}
                >
                  {customers.map((c) => (
                    <MenuItem key={c.customer_id} value={c.customer_id}>
                      {c.name} ({c.vat_or_cf})
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            <Grid item xs={12} md={6}>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                {t('licenses.create.orEnterManually')}
              </Typography>
            </Grid>
            <Grid item xs={12} md={6}>
              <TextField
                label={t('licenses.create.customerName')}
                fullWidth
                size="small"
                value={newLicense.customer_name}
                onChange={(e) => setNewLicense({ ...newLicense, customer_name: e.target.value })}
                required
              />
            </Grid>
            <Grid item xs={12} md={6}>
              <TextField
                label={t('licenses.create.vatOrCf')}
                fullWidth
                size="small"
                value={newLicense.customer_vat}
                onChange={(e) => setNewLicense({ ...newLicense, customer_vat: e.target.value })}
                required
              />
            </Grid>
            
            {/* Entitlements - solo se NON in modalità Multi-App */}
            {!useMultiApp && (
              <>
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ mb: 1, mt: 2 }}>{t('licenses.create.modulesAndLimitsSection')}</Typography>
                </Grid>
                <Grid item xs={12}>
                  <FormControl fullWidth size="small">
                    <InputLabel>{t('licenses.create.roles')}</InputLabel>
                    <Select
                      multiple
                      label={t('licenses.create.roles')}
                      value={selectedRoleIds}
                      onChange={(e) => setSelectedRoleIds(e.target.value as number[])}
                      renderValue={() => (
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                          {selectedRoles.map((role) => (
                            <Chip key={role.id} label={role.name} size="small" />
                          ))}
                        </Box>
                      )}
                    >
                      {roles.length === 0 && (
                        <MenuItem disabled>{t('licenses.create.noRoles')}</MenuItem>
                      )}
                      {roles.map((role) => {
                        const apps = Array.from(new Set(role.modules.map((m) => m.app_id))).map(appDisplayName);
                        return (
                          <MenuItem key={role.id} value={role.id}>
                            <Box>
                              <Typography variant="body2" component="span"><strong>{role.name}</strong></Typography>
                              <Typography variant="caption" color="text.secondary" display="block">
                                {t('licenses.create.roleSummary', { count: role.modules.length, apps: apps.join(', ') })}
                              </Typography>
                            </Box>
                          </MenuItem>
                        );
                      })}
                    </Select>
                  </FormControl>
                </Grid>
                {(Object.keys(roleModulesByApp).length > 0 || newLicense.modules.length > 0) && (
                  <Grid item xs={12}>
                    <Paper variant="outlined" sx={{ p: 1.5 }}>
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                        {t('licenses.create.resultingModules', { count: effectiveModules.length })}
                      </Typography>
                      {Object.entries(moduleDistribution.byApp).map(([appId, codes]) => (
                        <Box key={appId} sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 0.5, flexWrap: 'wrap' }}>
                          <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 160 }}>{appDisplayName(appId)}</Typography>
                          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                            {codes.map((code) => (
                              <Chip
                                key={code} size="small" variant="outlined"
                                label={isWholeApp(availableApps.find((a) => a.id === appId), codes) ? t('licenses.create.wholeApp') : code}
                              />
                            ))}
                          </Box>
                        </Box>
                      ))}
                      {newLicense.modules.length > 0 && (
                        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
                          <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 160 }}>{replacingLicense ? t('licenses.replace.currentModules') : t('licenses.create.extraModules')}</Typography>
                          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                            {newLicense.modules.map((code) => (
                              <Chip
                                key={code} label={code} size="small" color="primary" variant="outlined"
                                onDelete={() => setNewLicense({ ...newLicense, modules: newLicense.modules.filter((m) => m !== code) })}
                              />
                            ))}
                          </Box>
                        </Box>
                      )}
                      {moduleDistribution.unknown.length > 0 && (
                        <Alert severity="warning" sx={{ mt: 1 }}>
                          {t('licenses.create.unknownModules', { codes: moduleDistribution.unknown.join(', ') })}
                        </Alert>
                      )}
                    </Paper>
                  </Grid>
                )}
                <Grid item xs={6} md={3}>
                  <TextField
                    label={t('licenses.create.maxUsers')}
                    type="number"
                    fullWidth
                    size="small"
                    value={newLicense.max_users}
                    onChange={(e) => setNewLicense({ ...newLicense, max_users: parseInt(e.target.value) || 1 })}
                    inputProps={{ min: 1 }}
                  />
                </Grid>
                <Grid item xs={6} md={3}>
                  <TextField
                    label={t('licenses.create.maxInstances')}
                    type="number"
                    fullWidth
                    size="small"
                    value={newLicense.max_instances}
                    onChange={(e) => setNewLicense({ ...newLicense, max_instances: parseInt(e.target.value) || 1 })}
                    inputProps={{ min: 1 }}
                  />
                </Grid>
                <Grid item xs={6} md={3}>
                  <TextField
                    label={t('licenses.create.maxConcurrent')}
                    type="number"
                    fullWidth
                    size="small"
                    value={newLicense.max_concurrent_users}
                    onChange={(e) => setNewLicense({ ...newLicense, max_concurrent_users: e.target.value })}
                    inputProps={{ min: 1 }}
                    helperText={t('licenses.create.maxConcurrentHelper')}
                  />
                </Grid>
              </>
            )}
            <Grid item xs={6} md={3}>
              <TextField
                label={t('licenses.create.maxVersion')}
                fullWidth
                size="small"
                required
                value={newLicense.max_version}
                onChange={(e) => setNewLicense({ ...newLicense, max_version: e.target.value })}
                helperText={t('licenses.create.maxVersionHelper')}
              />
            </Grid>
            
            <Grid item xs={12} md={6}>
              <FormControl fullWidth size="small">
                <InputLabel>{t('licenses.create.deploymentType')}</InputLabel>
                <Select
                  label={t('licenses.create.deploymentType')}
                  value={newLicense.deployment_type}
                  onChange={(e) => setNewLicense({ ...newLicense, deployment_type: e.target.value })}
                >
                  <MenuItem value="on_prem">{t('licenses.create.deploymentOnPrem')}</MenuItem>
                  <MenuItem value="cloud">{t('licenses.create.deploymentCloud')}</MenuItem>
                  <MenuItem value="hybrid">{t('licenses.create.deploymentHybrid')}</MenuItem>
                </Select>
              </FormControl>
            </Grid>
            <Grid item xs={12} md={6}>
              <TextField
                label={t('licenses.create.fingerprint')}
                fullWidth
                size="small"
                required
                value={newLicense.fingerprint}
                onChange={(e) => setNewLicense({ ...newLicense, fingerprint: e.target.value })}
                placeholder={t('licenses.create.fingerprintPlaceholder')}
                helperText={t('licenses.create.fingerprintHelper')}
              />
              <Box sx={{ mt: 1 }}>
                <FingerprintFromFile
                  value={newLicense.fingerprint.trim()}
                  onPick={(fp) => setNewLicense((prev: typeof newLicense) => ({ ...prev, fingerprint: fp }))}
                />
              </Box>
            </Grid>
            
            {/* Validity */}
            <Grid item xs={12}>
              <Typography variant="subtitle2" sx={{ mb: 1, mt: 2 }}>{t('licenses.create.validitySection')}</Typography>
            </Grid>
            <Grid item xs={12} md={6}>
              <TextField
                label={t('licenses.create.expiresAt')}
                type="date"
                fullWidth
                size="small"
                value={newLicense.expires_at}
                onChange={(e) => setNewLicense({ ...newLicense, expires_at: e.target.value })}
                InputLabelProps={{ shrink: true }}
                required
              />
            </Grid>
            <Grid item xs={12} md={6}>
              <TextField
                label={t('licenses.create.maintenanceUntil')}
                type="date"
                fullWidth
                size="small"
                value={newLicense.maintenance_until}
                onChange={(e) => setNewLicense({ ...newLicense, maintenance_until: e.target.value })}
                InputLabelProps={{ shrink: true }}
              />
            </Grid>
            
            {/* Multi-App Entitlements */}
            <Grid item xs={12}>
              <Divider sx={{ my: 2 }} />
              <FormControlLabel
                control={
                  <Switch
                    checked={useMultiApp}
                    onChange={(e) => setUseMultiApp(e.target.checked)}
                  />
                }
                label={
                  <Box>
                    <Typography variant="subtitle2">{t('licenses.create.multiAppToggleTitle')}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {t('licenses.create.multiAppToggleSubtitle')}
                    </Typography>
                  </Box>
                }
              />
            </Grid>
            
            {useMultiApp && (
              <>
                {/* Global Limits */}
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ mt: 2, mb: 1 }}>{t('licenses.create.globalLimitsSection')}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {t('licenses.create.globalLimitsHelper')}
                  </Typography>
                </Grid>
                <Grid item xs={4}>
                  <TextField
                    label={t('licenses.create.totalUsers')}
                    type="number"
                    fullWidth
                    size="small"
                    value={globalLimits.max_total_users ?? -1}
                    onChange={(e) => setGlobalLimits({ ...globalLimits, max_total_users: parseInt(e.target.value) || -1 })}
                    inputProps={{ min: -1 }}
                  />
                </Grid>
                
                {/* App Selection */}
                <Grid item xs={12}>
                  <Typography variant="subtitle2" sx={{ mt: 2, mb: 1 }}>{t('licenses.create.applicationsSection')}</Typography>
                  {appsError && (
                    <Alert
                      severity="warning"
                      sx={{ mb: 1 }}
                      action={<Button color="inherit" size="small" onClick={loadAppsConfig}>{t('licenses.retry')}</Button>}
                    >
                      {appsError}
                    </Alert>
                  )}
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                    {t('licenses.create.appsChecklistHelper')}
                  </Typography>
                  {availableApps.length > 0 && (() => {
                    const selectedCount = availableApps.filter((a) => appsEntitlements[a.id]).length;
                    return (
                      <Paper variant="outlined" sx={{ px: 2, py: 1 }}>
                        <FormControlLabel
                          control={
                            <Checkbox
                              size="small"
                              checked={selectedCount === availableApps.length}
                              indeterminate={selectedCount > 0 && selectedCount < availableApps.length}
                              onChange={(e) => toggleAllAppEntitlements(e.target.checked)}
                            />
                          }
                          label={<strong>{t('licenses.create.selectAllApps', { selected: selectedCount, total: availableApps.length })}</strong>}
                        />
                        <Divider sx={{ my: 0.5 }} />
                        <Grid container>
                          {availableApps.map((app) => (
                            <Grid item xs={12} sm={6} key={app.id}>
                              <FormControlLabel
                                control={
                                  <Checkbox
                                    size="small"
                                    checked={!!appsEntitlements[app.id]}
                                    onChange={(e) => toggleAppEntitlement(app.id, e.target.checked)}
                                  />
                                }
                                label={<Typography variant="body2">{app.name}</Typography>}
                              />
                            </Grid>
                          ))}
                        </Grid>
                      </Paper>
                    );
                  })()}
                </Grid>
                
                {/* App Entitlements */}
                {Object.entries(appsEntitlements).map(([appId, ent]: [string, AppEntitlement]) => {
                  const appInfo = availableApps.find(a => a.id === appId);
                  // Catalogo dell'app più gli eventuali moduli già in licenza che non ci sono
                  // (es. "Aggiorna" di una licenza vecchia): così non si perdono in silenzio
                  const catalogCodes = appCatalogModules(appId);
                  const moduleCodes = Array.from(new Set([...catalogCodes, ...ent.modules]));
                  const wholeApp = isWholeApp(appInfo, ent.modules);
                  const allChecked = moduleCodes.length > 0 && moduleCodes.every((m) => ent.modules.includes(m));
                  return (
                    <Grid item xs={12} key={appId}>
                      <Accordion disableGutters>
                        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                          <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', justifyContent: 'space-between' }}>
                            <Box>
                              <Typography variant="subtitle2">{appInfo?.name || appId}</Typography>
                              <Typography variant="caption" color="text.secondary">{appInfo?.description}</Typography>
                            </Box>
                            <Chip
                              size="small"
                              sx={{ mr: 1 }}
                              color={(wholeApp ? appInfo?.modules_known === false : ent.modules.length === 0) ? 'warning' : 'default'}
                              label={wholeApp
                                ? t(appInfo?.modules_known === false ? 'licenses.create.wholeAppToCheck' : 'licenses.create.wholeApp')
                                : t('licenses.create.modulesCount', { selected: ent.modules.length, total: moduleCodes.length })}
                            />
                          </Box>
                        </AccordionSummary>
                        <AccordionDetails>
                          <Grid container spacing={2}>
                            <Grid item xs={12}>
                              <FormControlLabel
                                control={
                                  <Switch
                                    checked={ent.enabled}
                                    onChange={(e) => updateAppEntitlement(appId, 'enabled', e.target.checked)}
                                    size="small"
                                  />
                                }
                                label={t('licenses.create.appEnabled')}
                              />
                            </Grid>
                            <Grid item xs={12}>
                              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <Typography variant="caption" fontWeight={600}>{t('licenses.create.userLimitsPerRole')}</Typography>
                                {Object.keys(appsEntitlements).length > 1 && (
                                  <Button size="small" onClick={() => applyLimitsToAllApps(appId)}>
                                    {t('licenses.create.applyLimitsToAll')}
                                  </Button>
                                )}
                              </Box>
                            </Grid>
                            <Grid item xs={4}>
                              <TextField
                                label={t('licenses.create.roleAdmin')}
                                type="number"
                                fullWidth
                                size="small"
                                value={ent.users.admin}
                                onChange={(e) => updateAppUserLimit(appId, 'admin', parseInt(e.target.value) || 0)}
                                inputProps={{ min: -1 }}
                                helperText={t('licenses.create.unlimitedHelper')}
                              />
                            </Grid>
                            <Grid item xs={4}>
                              <TextField
                                label={t('licenses.create.roleStandard')}
                                type="number"
                                fullWidth
                                size="small"
                                value={ent.users.standard}
                                onChange={(e) => updateAppUserLimit(appId, 'standard', parseInt(e.target.value) || 0)}
                                inputProps={{ min: -1 }}
                                helperText={t('licenses.create.unlimitedHelper')}
                              />
                            </Grid>
                            <Grid item xs={4}>
                              <TextField
                                label={t('licenses.create.roleViewer')}
                                type="number"
                                fullWidth
                                size="small"
                                value={ent.users.viewer}
                                onChange={(e) => updateAppUserLimit(appId, 'viewer', parseInt(e.target.value) || 0)}
                                inputProps={{ min: -1 }}
                                helperText={t('licenses.create.unlimitedHelper')}
                              />
                            </Grid>
                            <Grid item xs={6}>
                              <TextField
                                label={t('licenses.create.maxInstances')}
                                type="number"
                                fullWidth
                                size="small"
                                value={ent.max_instances}
                                onChange={(e) => updateAppEntitlement(appId, 'max_instances', parseInt(e.target.value) || 1)}
                                inputProps={{ min: 1 }}
                              />
                            </Grid>
                            <Grid item xs={12}>
                              <Typography variant="caption" fontWeight={600}>{t('licenses.create.appModules')}</Typography>
                              {wholeApp ? (
                                appInfo?.modules_known === false ? (
                                  <Alert severity="warning" sx={{ mt: 0.5 }}>{t('licenses.create.wholeAppUnverified')}</Alert>
                                ) : (
                                  <Alert severity="info" sx={{ mt: 0.5 }}>{t('licenses.create.wholeAppHelper')}</Alert>
                                )
                              ) : moduleCodes.length === 0 ? (
                                <Alert severity="warning" sx={{ mt: 0.5 }}>{t('licenses.create.noModuleCatalog')}</Alert>
                              ) : (
                                <Paper variant="outlined" sx={{ px: 2, py: 1, mt: 0.5 }}>
                                  <FormControlLabel
                                    control={
                                      <Checkbox
                                        size="small"
                                        checked={allChecked}
                                        indeterminate={ent.modules.length > 0 && !allChecked}
                                        onChange={(e) => setAllAppModules(appId, moduleCodes, e.target.checked)}
                                      />
                                    }
                                    label={<strong>{t('licenses.create.selectAllModules')}</strong>}
                                  />
                                  <Divider sx={{ my: 0.5 }} />
                                  {/* Solo i moduli di questa app: app diverse hanno codici uguali */}
                                  {moduleCodes.map((code) => (
                                    <Box key={code}>
                                      <FormControlLabel
                                        sx={{ alignItems: 'flex-start', py: 0.25 }}
                                        control={
                                          <Checkbox
                                            size="small"
                                            sx={{ pt: 0.25 }}
                                            checked={ent.modules.includes(code)}
                                            onChange={(e) => toggleAppModule(appId, code, e.target.checked)}
                                          />
                                        }
                                        label={renderModuleOption(code, appId)}
                                      />
                                    </Box>
                                  ))}
                                </Paper>
                              )}
                            </Grid>
                          </Grid>
                        </AccordionDetails>
                      </Accordion>
                    </Grid>
                  );
                })}
              </>
            )}
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeCreateDialog}>{t('common.cancel')}</Button>
          <Button
            variant="contained"
            onClick={requestCreateLicense}
            disabled={!newLicense.customer_name || !newLicense.customer_vat || !newLicense.expires_at
              || !newLicense.max_version.trim() || !newLicense.fingerprint.trim()}
          >
            {replacingLicense ? t('licenses.replace.submit') : t('licenses.create.createButton')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Conferma app senza moduli */}
      <ExcludedAppsDialog
        open={confirmExcludedOpen}
        apps={excludedApps}
        onCancel={() => setConfirmExcludedOpen(false)}
        onConfirm={() => { setConfirmExcludedOpen(false); handleCreateLicense(); }}
      />

      {/* View License Dialog */}
      <Dialog open={viewDialogOpen} onClose={() => setViewDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>
          {t('licenses.view.title')}
          <Chip
            label={statusLabel(selectedLicense?.status)}
            size="small"
            color={STATUS_COLORS[selectedLicense?.status || ''] || 'default'}
            sx={{ ml: 2 }}
          />
        </DialogTitle>
        <DialogContent>
          {selectedLicense && (
            <Box>
              <Typography variant="h6" sx={{ mb: 2 }}>
                {selectedLicense.license_id}
              </Typography>

              {/* Storico: revoca e sostituzione */}
              {selectedLicense.status === 'revoked' && (
                <Alert severity="error" sx={{ mb: 2 }}>
                  {t('licenses.revoke.details', {
                    date: formatDate(selectedLicense.revoked_at || undefined),
                    by: selectedLicense.revoked_by || '-',
                    reason: selectedLicense.revocation_reason || '-',
                  })}
                </Alert>
              )}
              {selectedLicense.replaced_by_license_id && (
                <Alert severity="info" sx={{ mb: 2 }}>{t('licenses.replace.replacedBy', { id: selectedLicense.replaced_by_license_id })}</Alert>
              )}
              {selectedLicense.replaces_license_id && (
                <Alert severity="info" sx={{ mb: 2 }}>{t('licenses.replace.replaces', { id: selectedLicense.replaces_license_id })}</Alert>
              )}
              
              <Typography variant="subtitle2" color="text.secondary">{t('licenses.view.customer')}</Typography>
              <Typography sx={{ mb: 2 }}>
                {selectedLicense.customer.name}<br />
                <Typography component="span" variant="body2" color="text.secondary">
                  {selectedLicense.customer.vat_or_cf}
                </Typography>
              </Typography>
              
              <Typography variant="subtitle2" color="text.secondary">{t('licenses.view.modules')}</Typography>
              {selectedLicense.modules_by_app && Object.keys(selectedLicense.modules_by_app).length > 0 ? (
                <Box sx={{ mb: 2 }}>
                  {Object.entries(selectedLicense.modules_by_app).map(([appId, codes]: [string, string[]]) => (
                    <Box key={appId} sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 0.5, flexWrap: 'wrap' }}>
                      <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 140 }}>{appDisplayName(appId)}</Typography>
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                        {codes.map((m) => <Chip key={m} label={m} size="small" />)}
                      </Box>
                    </Box>
                  ))}
                </Box>
              ) : (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 2 }}>
                  {selectedLicense.entitlements.modules.map((m) => (
                    <Chip key={m} label={m} size="small" />
                  ))}
                </Box>
              )}
              
              <Typography variant="subtitle2" color="text.secondary">{t('licenses.view.limits')}</Typography>
              <Typography sx={{ mb: 2 }}>
                {t('licenses.view.maxUsersInstances', {
                  users: formatMaxUsers(selectedLicense.entitlements.max_users),
                  instances: selectedLicense.entitlements.max_instances,
                })}
              </Typography>
              
              <Typography variant="subtitle2" color="text.secondary">{t('licenses.view.deployment')}</Typography>
              <Typography sx={{ mb: 2 }}>
                {selectedLicense.environment.deployment_type}
                {selectedLicense.environment.fingerprint && (
                  <><br />{t('licenses.view.fingerprint', { fingerprint: selectedLicense.environment.fingerprint })}</>
                )}
              </Typography>
              
              <Typography variant="subtitle2" color="text.secondary">{t('licenses.view.validity')}</Typography>
              <Typography>
                {t('licenses.view.issued', { date: formatDate(selectedLicense.validity.issued_at) })}<br />
                {t('licenses.view.expires', { date: formatDate(selectedLicense.validity.expires_at) })}<br />
                {t('licenses.view.maintenanceUntil', { date: formatDate(selectedLicense.validity.maintenance_until) })}
              </Typography>
              
              {/* Multi-App Entitlements */}
              {selectedLicense.apps_entitlements && Object.keys(selectedLicense.apps_entitlements).length > 0 && (
                <>
                  <Divider sx={{ my: 2 }} />
                  <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
                    {t('licenses.view.multiAppEntitlements')}
                  </Typography>
                  {Object.entries(selectedLicense.apps_entitlements).map(([appId, ent]: [string, AppEntitlement]) => {
                    const appInfo = availableApps.find(a => a.id === appId);
                    return (
                      <Box key={appId} sx={{ mb: 2, p: 1.5, bgcolor: 'grey.50', borderRadius: 1 }}>
                        <Typography variant="body2" fontWeight={600}>
                          {appInfo?.name || appId}
                          {!ent.enabled && <Chip label={t('licenses.view.disabled')} size="small" color="warning" sx={{ ml: 1 }} />}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {t('licenses.view.appUsers', {
                            admin: ent.users.admin === -1 ? '∞' : ent.users.admin,
                            standard: ent.users.standard === -1 ? '∞' : ent.users.standard,
                            viewer: ent.users.viewer === -1 ? '∞' : ent.users.viewer,
                          })}
                        </Typography>
                        <br />
                        <Typography variant="caption" color="text.secondary">
                          {t('licenses.view.appInstancesModules', {
                            instances: ent.max_instances,
                            modules: entitlementModulesLabel(appId, ent.modules || []),
                          })}
                        </Typography>
                      </Box>
                    );
                  })}
                </>
              )}
              
              {!!selectedLicense.global_limits?.max_total_users && (
                <>
                  <Typography variant="subtitle2" color="text.secondary" sx={{ mt: 2 }}>{t('licenses.view.globalLimitsSection')}</Typography>
                  <Typography variant="body2">
                    {t('licenses.view.globalLimitsLine', {
                      users: selectedLicense.global_limits.max_total_users,
                    })}
                  </Typography>
                </>
              )}
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            startIcon={<DownloadIcon />}
            disabled={!selectedLicense || NOT_DISTRIBUTABLE_STATUSES.includes(selectedLicense.status)}
            onClick={() => {
              if (selectedLicense) handleDownloadLicense(selectedLicense.license_id);
            }}
          >
            {t('licenses.view.downloadSigned')}
          </Button>
          <Button onClick={() => setViewDialogOpen(false)}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>

      {/* Revoca */}
      <Dialog open={!!revokeTarget} onClose={() => !revoking && setRevokeTarget(null)} maxWidth="sm" fullWidth>
        <DialogTitle>{t('licenses.revoke.title', { id: revokeTarget?.license_id })}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1 }}>
            {t('licenses.revoke.what', { customer: revokeTarget?.customer.name })}
          </Typography>
          <Alert severity="warning" sx={{ mb: 2 }}>{t('licenses.revoke.limit')}</Alert>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {t('licenses.revoke.hint')}
          </Typography>
          <TextField
            label={t('licenses.revoke.reason')}
            fullWidth
            required
            multiline
            minRows={2}
            autoFocus
            value={revokeReason}
            onChange={(e) => setRevokeReason(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRevokeTarget(null)} disabled={revoking}>{t('common.cancel')}</Button>
          <Button color="error" variant="contained" onClick={handleRevoke} disabled={revoking || !revokeReason.trim()}>
            {t('licenses.revoke.confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </PramaLayout>
  );
};

export default LicensesPage;
