/**
 * Procedure guidate per le licenze: "Nuova licenza" e "Aggiorna o rinnova una licenza".
 * Un passo per volta (cliente, moduli, utenti, scadenze, installazione, riepilogo), con la
 * spiegazione di ogni campo accanto e i controlli che il Portal applica al caricamento
 * (versione massima, fingerprint e fine manutenzione obbligatori): una licenza che il Portal
 * rifiuterebbe non arriva al riepilogo.
 * Produce solo licenze in formato piatto (entitlements), l'unico che il Portal legge per tutte le app.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Card, CardContent, Checkbox, Chip, CircularProgress,
  FormControl, FormControlLabel, Grid, InputLabel, Link, List, ListItemButton, ListItemText,
  MenuItem, Paper, Radio, RadioGroup, Select, Step, StepLabel, Stepper, Switch, Table, TableBody,
  TableCell, TableRow, TextField, Typography,
} from '@mui/material';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import DownloadIcon from '@mui/icons-material/Download';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { PramaLayout } from '../components/PramaLayout';
import { PageHeader } from '../components/ui';
import { FingerprintFromFile } from '../components/FingerprintFromFile';
import { apiClient } from '../services/apiClient';
import { authGuard } from '../services/authGuard';
import { ExcludedAppsDialog } from '../components/ExcludedAppsDialog';
import { AppConfig, ModuleCatalogEntry, Role, distributeModules, appsExcludedByModules, fetchApps, groupRoleModules, isWholeApp, pickLocalized, rolesApi } from '../services/modules';

export type WizardMode = 'new' | 'update';

interface WizardLicense {
  license_id: string;
  customer: { name: string; vat_or_cf: string };
  entitlements: {
    modules: string[]; max_users: number; max_instances: number;
    max_version?: string | null; max_concurrent_users?: number | null;
  };
  environment: { fingerprint?: string | null; deployment_type: string };
  validity: { issued_at?: string; expires_at: string; maintenance_until?: string | null };
  status: string;
  apps_entitlements?: Record<string, unknown> | null;
}

interface CustomerOption { customer_id: string; name: string; vat_or_cf: string }

const UPDATABLE = ['active', 'expired', 'suspended'];
const ANY_VERSION = '999.x';

// --- date (stringhe YYYY-MM-DD, senza fusi orari) ---
const todayIso = () => new Date().toISOString().slice(0, 10);
function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y + years, m - 1, d));
  // 29 febbraio → 28 febbraio negli anni non bisestili
  if (date.getUTCMonth() !== m - 1) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

interface FormState {
  customer_name: string;
  customer_vat: string;
  roleIds: number[];
  extraModules: string[];
  allModules: boolean;
  max_users: number;
  limitConcurrent: boolean;
  max_concurrent_users: number;
  max_instances: number;
  expires_at: string;
  maintenanceSameAsExpiry: boolean;
  maintenance_until: string;
  versionMode: 'any' | 'major';
  versionMajor: string;
  deployment_type: string;
  fingerprint: string;
}

const emptyForm = (): FormState => ({
  customer_name: '', customer_vat: '', roleIds: [], extraModules: [], allModules: false,
  max_users: 10, limitConcurrent: false, max_concurrent_users: 5, max_instances: 1,
  expires_at: addYears(todayIso(), 1), maintenanceSameAsExpiry: true, maintenance_until: '',
  versionMode: 'any', versionMajor: '1', deployment_type: 'on_prem', fingerprint: '',
});

function formFromLicense(lic: WizardLicense): FormState {
  const mv = lic.entitlements.max_version || '';
  const major = /^(\d+)\.x$/i.exec(mv);
  const modules = lic.entitlements.modules || [];
  return {
    customer_name: lic.customer.name,
    customer_vat: lic.customer.vat_or_cf,
    roleIds: [],
    extraModules: modules.filter((m) => m !== '*'),
    allModules: modules.includes('*'),
    max_users: lic.entitlements.max_users,
    limitConcurrent: !!lic.entitlements.max_concurrent_users,
    max_concurrent_users: lic.entitlements.max_concurrent_users || 5,
    max_instances: lic.entitlements.max_instances,
    expires_at: lic.validity.expires_at,
    maintenanceSameAsExpiry: !lic.validity.maintenance_until || lic.validity.maintenance_until === lic.validity.expires_at,
    maintenance_until: lic.validity.maintenance_until || '',
    versionMode: major && mv !== ANY_VERSION ? 'major' : 'any',
    versionMajor: major && mv !== ANY_VERSION ? major[1] : '1',
    deployment_type: lic.environment.deployment_type || 'on_prem',
    fingerprint: lic.environment.fingerprint || '',
  };
}

/** Spiegazione del passo, accanto ai campi. */
const HelpPanel: React.FC<{ title: string; points: string[]; guideAnchor?: string }> = ({ title, points, guideAnchor }) => {
  const { t } = useTranslation();
  return (
    <Paper variant="outlined" sx={{ p: 2, bgcolor: 'action.hover', height: '100%' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <LightbulbOutlinedIcon fontSize="small" color="primary" />
        <Typography variant="subtitle2">{title}</Typography>
      </Box>
      <Box component="ul" sx={{ m: 0, pl: 2.5, '& li': { mb: 0.75 } }}>
        {points.map((p, i) => <Typography component="li" variant="body2" key={i}>{p}</Typography>)}
      </Box>
      {guideAnchor && (
        <Link component={RouterLink} to={`/guide#${guideAnchor}`} variant="body2" sx={{ display: 'inline-block', mt: 1 }}>
          {t('wizard.readGuide')}
        </Link>
      )}
    </Paper>
  );
};

const LicenseWizardPage: React.FC<{ mode: WizardMode }> = ({ mode }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const isAdmin = !!authGuard.getCurrentUser()?.is_admin;
  const lang = i18n.language?.slice(0, 2) || 'it';

  const [step, setStep] = useState(0);
  const [form, setForm] = useState<FormState>(emptyForm);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const [apps, setApps] = useState<AppConfig[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [licenses, setLicenses] = useState<WizardLicense[]>([]);
  const [source, setSource] = useState<WizardLicense | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmExcludedOpen, setConfirmExcludedOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [issuedId, setIssuedId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);

  // Si riparte da capo cambiando procedura dal menu
  useEffect(() => {
    setStep(0); setForm(emptyForm()); setSource(null); setIssuedId(null);
    setShowErrors(false); setSubmitError(null); setDownloaded(false); setDownloadError(null);
  }, [mode]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    Promise.all([
      fetchApps().then((r) => r.apps).catch(() => [] as AppConfig[]),
      rolesApi.list().catch(() => [] as Role[]),
      apiClient.get<CustomerOption[]>('/api/customers/all').catch(() => [] as CustomerOption[]),
      mode === 'update'
        ? apiClient.get<{ licenses: WizardLicense[] }>('/api/licenses/?limit=1000').then((r) => r.licenses)
        : Promise.resolve([] as WizardLicense[]),
    ])
      .then(([a, r, c, l]) => {
        if (cancelled) return;
        setApps(a); setRoles(r); setCustomers(c); setLicenses(l);
      })
      .catch((err) => { if (!cancelled) setLoadError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [mode]);

  const steps = useMemo(() => {
    const base = ['customer', 'modules', 'users', 'dates', 'installation', 'summary'];
    return mode === 'update' ? ['choose', ...base] : base;
  }, [mode]);
  const stepKey = steps[step];

  // --- moduli ---
  const appName = (appId: string) => apps.find((a) => a.id === appId)?.name || appId;
  const selectedRoles = roles.filter((r) => form.roleIds.includes(r.id));
  const roleModulesByApp = groupRoleModules(selectedRoles);
  const effectiveModules = form.allModules
    ? ['*']
    : Array.from(new Set([...Object.values(roleModulesByApp).flat(), ...form.extraModules])).sort();
  // Come il backend divide i moduli: ognuno solo alle app che lo hanno nel catalogo
  const moduleDistribution = distributeModules(effectiveModules, apps);
  // App che riceverebbero una lista vuota di moduli: si conferma prima di firmare
  const excludedApps = appsExcludedByModules(effectiveModules, apps);
  // Codici presenti in più app: con la licenza piatta valgono per tutte (vedi guida)
  const catalogIndex = useMemo(() => {
    const idx: Record<string, { app: AppConfig; entry?: ModuleCatalogEntry }[]> = {};
    apps.forEach((app) => {
      const entries = app.modules_catalog || [];
      app.modules.forEach((code) => {
        (idx[code] ||= []).push({ app, entry: entries.find((e) => e.code === code) });
      });
    });
    return idx;
  }, [apps]);
  const sharedCodes = effectiveModules.filter((c) => c !== '*' && (catalogIndex[c]?.length || 0) > 1);
  const moduleLabel = (code: string) => {
    const hits = catalogIndex[code];
    const name = hits && hits.length === 1 ? pickLocalized(hits[0].entry?.name, lang) : undefined;
    return name ? `${name} (${code})` : code;
  };

  // --- valori derivati ---
  const maintenance = form.maintenanceSameAsExpiry ? form.expires_at : form.maintenance_until;
  const maxVersion = form.versionMode === 'any' ? ANY_VERSION : `${form.versionMajor.trim()}.x`;
  const today = todayIso();

  // --- controlli per passo ---
  const stepErrors = (key: string): string[] => {
    const errs: string[] = [];
    if (key === 'choose' && !source) errs.push(t('wizard.errors.chooseLicense'));
    if (key === 'customer') {
      if (!form.customer_name.trim()) errs.push(t('wizard.errors.customerName'));
      if (!form.customer_vat.trim()) errs.push(t('wizard.errors.customerVat'));
      else if (form.customer_vat.trim().length > 20) errs.push(t('wizard.errors.customerVatLength'));
    }
    if (key === 'modules' && effectiveModules.length === 0) errs.push(t('wizard.errors.noModules'));
    if (key === 'users') {
      if (!(form.max_users >= 1)) errs.push(t('wizard.errors.maxUsers'));
      if (!(form.max_instances >= 1)) errs.push(t('wizard.errors.maxInstances'));
      if (form.limitConcurrent && !(form.max_concurrent_users >= 1)) errs.push(t('wizard.errors.concurrent'));
    }
    if (key === 'dates') {
      if (!form.expires_at) errs.push(t('wizard.errors.expires'));
      else if (form.expires_at < today) errs.push(t('wizard.errors.expiresPast'));
      if (!maintenance) errs.push(t('wizard.errors.maintenance'));
      else if (maintenance < today) errs.push(t('wizard.errors.maintenancePast'));
      if (form.versionMode === 'major' && !/^\d+$/.test(form.versionMajor.trim())) errs.push(t('wizard.errors.version'));
    }
    if (key === 'installation' && !form.fingerprint.trim()) errs.push(t('wizard.errors.fingerprint'));
    return errs;
  };
  const currentErrors = stepErrors(stepKey);

  const next = () => {
    if (currentErrors.length > 0) { setShowErrors(true); return; }
    setShowErrors(false);
    setStep((s) => Math.min(s + 1, steps.length - 1));
  };
  const back = () => { setShowErrors(false); setStep((s) => Math.max(s - 1, 0)); };

  const chooseLicense = (lic: WizardLicense) => {
    setSource(lic);
    setForm(formFromLicense(lic));
  };

  // Avvisi (non bloccano) mostrati nel riepilogo
  const warnings: string[] = [];
  if (form.expires_at && daysBetween(today, form.expires_at) < 30) warnings.push(t('wizard.warnings.shortValidity'));
  if (maintenance && form.expires_at && maintenance > form.expires_at) warnings.push(t('wizard.warnings.maintenanceAfterExpiry'));
  if (form.limitConcurrent && form.max_concurrent_users > form.max_users) warnings.push(t('wizard.warnings.concurrentAboveMax'));
  if (sharedCodes.length > 0) warnings.push(t('wizard.warnings.sharedCodes', { codes: sharedCodes.join(', ') }));
  if (moduleDistribution.unknown.length > 0) warnings.push(t('licenses.create.unknownModules', { codes: moduleDistribution.unknown.join(', ') }));
  if (form.limitConcurrent) warnings.push(t('wizard.warnings.concurrentSupport'));

  const requestIssue = () => {
    if (excludedApps.length > 0) setConfirmExcludedOpen(true);
    else issue();
  };

  const issue = async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const payload = {
        customer: { name: form.customer_name.trim(), vat_or_cf: form.customer_vat.trim() },
        entitlements: {
          modules: effectiveModules,
          max_users: form.max_users,
          max_instances: form.max_instances,
          max_version: maxVersion,
          ...(form.limitConcurrent ? { max_concurrent_users: form.max_concurrent_users } : {}),
        },
        environment: { deployment_type: form.deployment_type, fingerprint: form.fingerprint.trim() },
        validity: { expires_at: form.expires_at, maintenance_until: maintenance },
      };
      const endpoint = mode === 'update' && source
        ? `/api/licenses/${encodeURIComponent(source.license_id)}/replace`
        : '/api/licenses/issue-license';
      const result = await apiClient.post<{ license: { license_id: string } }>(endpoint, payload);
      setIssuedId(result.license.license_id);
    } catch (err: any) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const download = async () => {
    if (!issuedId) return;
    setDownloadError(null);
    try {
      await apiClient.downloadJson(`/api/license-files/${issuedId}/download`, `${issuedId}.lic.json`);
      setDownloaded(true);
    } catch (err: any) {
      setDownloadError(err.message);
    }
  };

  const restart = () => {
    setStep(0); setForm(emptyForm()); setSource(null); setIssuedId(null);
    setShowErrors(false); setSubmitError(null); setDownloaded(false); setDownloadError(null);
  };

  const help = (key: string, anchor?: string) => (
    <HelpPanel
      title={t(`wizard.help.${key}.title`)}
      points={t(`wizard.help.${key}.points`, { returnObjects: true }) as string[]}
      guideAnchor={anchor}
    />
  );

  // ================= passi =================

  const renderChoose = () => {
    const candidates = licenses.filter((l) => UPDATABLE.includes(l.status));
    return (
      <Grid container spacing={3}>
        <Grid item xs={12} md={7}>
          {candidates.length === 0 ? (
            <Alert severity="info">{t('wizard.choose.none')}</Alert>
          ) : (
            <Paper variant="outlined" sx={{ maxHeight: 420, overflow: 'auto' }}>
              <List dense disablePadding>
                {candidates.map((l) => {
                  const multi = !!l.apps_entitlements && Object.keys(l.apps_entitlements).length > 0;
                  return (
                    <ListItemButton
                      key={l.license_id}
                      selected={source?.license_id === l.license_id}
                      disabled={multi}
                      onClick={() => chooseLicense(l)}
                      divider
                    >
                      <ListItemText
                        primary={`${l.customer.name} — ${l.license_id}`}
                        secondary={multi
                          ? t('wizard.choose.multiApp')
                          : t('wizard.choose.secondary', {
                            status: t(`licenses.statusLabels.${l.status}`, { defaultValue: l.status }),
                            expires: l.validity.expires_at,
                            modules: (l.entitlements.modules || []).length,
                          })}
                      />
                    </ListItemButton>
                  );
                })}
              </List>
            </Paper>
          )}
        </Grid>
        <Grid item xs={12} md={5}>{help('choose', 'update')}</Grid>
      </Grid>
    );
  };

  const renderCustomer = () => (
    <Grid container spacing={3}>
      <Grid item xs={12} md={7}>
        {mode === 'update' ? (
          <Alert severity="info" sx={{ mb: 2 }}>{t('wizard.customer.lockedInUpdate')}</Alert>
        ) : (
          <Autocomplete
            options={customers}
            getOptionLabel={(c: CustomerOption) => `${c.name} (${c.vat_or_cf})`}
            onChange={(_, c: CustomerOption | null) => { if (c) setForm((f) => ({ ...f, customer_name: c.name, customer_vat: c.vat_or_cf })); }}
            renderInput={(params) => (
              <TextField {...params} size="small" label={t('wizard.customer.pick')} helperText={t('wizard.customer.pickHelper')} />
            )}
            sx={{ mb: 2 }}
          />
        )}
        <TextField
          label={t('wizard.customer.name')} fullWidth size="small" required sx={{ mb: 2 }}
          value={form.customer_name} disabled={mode === 'update'}
          onChange={(e) => set('customer_name', e.target.value)}
        />
        <TextField
          label={t('wizard.customer.vat')} fullWidth size="small" required
          value={form.customer_vat} disabled={mode === 'update'}
          onChange={(e) => set('customer_vat', e.target.value)}
          inputProps={{ maxLength: 20 }}
        />
      </Grid>
      <Grid item xs={12} md={5}>{help('customer', 'before')}</Grid>
    </Grid>
  );

  const renderModules = () => (
    <Grid container spacing={3}>
      <Grid item xs={12} md={7}>
        <FormControlLabel
          control={<Switch checked={form.allModules} onChange={(e) => set('allModules', e.target.checked)} />}
          label={t('wizard.modules.all')}
          sx={{ mb: 1 }}
        />
        {!form.allModules && (
          <>
            {roles.length === 0 ? (
              <Alert severity="warning" sx={{ mb: 2 }}
                action={isAdmin ? <Button color="inherit" size="small" onClick={() => navigate('/roles?new=1')}>{t('wizard.modules.createRole')}</Button> : undefined}
              >
                {t('wizard.modules.noRoles')}
              </Alert>
            ) : (
              <Paper variant="outlined" sx={{ mb: 2, maxHeight: 260, overflow: 'auto' }}>
                <List dense disablePadding>
                  {roles.map((r) => {
                    const checked = form.roleIds.includes(r.id);
                    const appIds = Array.from(new Set(r.modules.map((m) => m.app_id)));
                    return (
                      <ListItemButton key={r.id} divider
                        onClick={() => set('roleIds', checked ? form.roleIds.filter((id) => id !== r.id) : [...form.roleIds, r.id])}
                      >
                        <Checkbox edge="start" size="small" checked={checked} tabIndex={-1} disableRipple />
                        <ListItemText
                          primary={r.name}
                          secondary={t('wizard.modules.roleSecondary', {
                            count: r.modules.length, apps: appIds.map(appName).join(', '),
                          })}
                        />
                      </ListItemButton>
                    );
                  })}
                </List>
              </Paper>
            )}
            {form.extraModules.length > 0 && (
              <Box sx={{ mb: 2 }}>
                <Typography variant="caption" color="text.secondary">
                  {mode === 'update' ? t('wizard.modules.currentModules') : t('wizard.modules.extraModules')}
                </Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                  {form.extraModules.map((code) => (
                    <Chip key={code} size="small" label={moduleLabel(code)}
                      onDelete={() => set('extraModules', form.extraModules.filter((m) => m !== code))} />
                  ))}
                </Box>
              </Box>
            )}
          </>
        )}
        <Paper variant="outlined" sx={{ p: 1.5 }}>
          <Typography variant="subtitle2" gutterBottom>
            {t('wizard.modules.result', { count: effectiveModules.length })}
          </Typography>
          {form.allModules ? (
            <Typography variant="body2">{t('wizard.modules.allResult')}</Typography>
          ) : effectiveModules.length === 0 ? (
            <Typography variant="body2" color="text.secondary">{t('wizard.modules.empty')}</Typography>
          ) : (
            Object.entries(moduleDistribution.byApp).map(([appId, codes]) => (
              <Box key={appId} sx={{ mb: 0.75 }}>
                <Typography variant="caption" color="text.secondary">{appName(appId)}</Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                  {codes.map((c) => (
                    <Chip key={c} size="small" variant="outlined"
                      label={isWholeApp(apps.find((a) => a.id === appId), codes) ? t('licenses.create.wholeApp') : c} />
                  ))}
                </Box>
              </Box>
            ))
          )}
        </Paper>
      </Grid>
      <Grid item xs={12} md={5}>{help('modules', 'modules')}</Grid>
    </Grid>
  );

  const numberField = (label: string, value: number, onChange: (v: number) => void, helper?: string) => (
    <TextField
      label={label} type="number" fullWidth size="small" value={Number.isFinite(value) ? value : ''}
      onChange={(e) => onChange(parseInt(e.target.value, 10))}
      inputProps={{ min: 1 }} helperText={helper}
    />
  );

  const renderUsers = () => (
    <Grid container spacing={3}>
      <Grid item xs={12} md={7}>
        <Box sx={{ mb: 3 }}>
          {numberField(t('wizard.users.maxUsers'), form.max_users, (v) => set('max_users', v), t('wizard.users.maxUsersHelper'))}
        </Box>
        <FormControlLabel
          control={<Switch checked={form.limitConcurrent} onChange={(e) => set('limitConcurrent', e.target.checked)} />}
          label={t('wizard.users.limitConcurrent')}
        />
        {form.limitConcurrent ? (
          <Box sx={{ mt: 1, mb: 3 }}>
            {numberField(t('wizard.users.maxConcurrent'), form.max_concurrent_users, (v) => set('max_concurrent_users', v), t('wizard.users.maxConcurrentHelper'))}
          </Box>
        ) : (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3, ml: 6 }}>{t('wizard.users.noConcurrentLimit')}</Typography>
        )}
        {numberField(t('wizard.users.maxInstances'), form.max_instances, (v) => set('max_instances', v), t('wizard.users.maxInstancesHelper'))}
      </Grid>
      <Grid item xs={12} md={5}>{help('users', 'users')}</Grid>
    </Grid>
  );

  const renderDates = () => {
    const base = mode === 'update' && source && source.validity.expires_at > today ? source.validity.expires_at : today;
    return (
      <Grid container spacing={3}>
        <Grid item xs={12} md={7}>
          <Typography variant="subtitle2" gutterBottom>{t('wizard.dates.expiresTitle')}</Typography>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
            {[1, 2, 3].map((y) => (
              <Button key={y} size="small" variant={form.expires_at === addYears(base, y) ? 'contained' : 'outlined'}
                onClick={() => set('expires_at', addYears(base, y))}>
                {mode === 'update' && base !== today ? t('wizard.dates.extendYears', { count: y }) : t('wizard.dates.years', { count: y })}
              </Button>
            ))}
          </Box>
          <TextField
            label={t('wizard.dates.expiresAt')} type="date" fullWidth size="small" required sx={{ mb: 3 }}
            value={form.expires_at} onChange={(e) => set('expires_at', e.target.value)}
            InputLabelProps={{ shrink: true }}
            helperText={form.expires_at ? t('wizard.dates.daysFromToday', { count: daysBetween(today, form.expires_at) }) : undefined}
          />

          <Typography variant="subtitle2" gutterBottom>{t('wizard.dates.maintenanceTitle')}</Typography>
          <FormControlLabel
            control={<Switch checked={form.maintenanceSameAsExpiry} onChange={(e) => set('maintenanceSameAsExpiry', e.target.checked)} />}
            label={t('wizard.dates.maintenanceSame')}
          />
          {!form.maintenanceSameAsExpiry && (
            <TextField
              label={t('wizard.dates.maintenanceUntil')} type="date" fullWidth size="small" required sx={{ mt: 1 }}
              value={form.maintenance_until} onChange={(e) => set('maintenance_until', e.target.value)}
              InputLabelProps={{ shrink: true }}
            />
          )}

          <Typography variant="subtitle2" sx={{ mt: 3 }} gutterBottom>{t('wizard.dates.versionTitle')}</Typography>
          <RadioGroup value={form.versionMode} onChange={(e) => set('versionMode', e.target.value as 'any' | 'major')}>
            <FormControlLabel value="any" control={<Radio size="small" />} label={t('wizard.dates.versionAny')} />
            <FormControlLabel value="major" control={<Radio size="small" />} label={t('wizard.dates.versionMajor')} />
          </RadioGroup>
          {form.versionMode === 'major' && (
            <TextField
              label={t('wizard.dates.versionMajorField')} size="small" sx={{ mt: 1, width: 200 }}
              value={form.versionMajor} onChange={(e) => set('versionMajor', e.target.value)}
              helperText={t('wizard.dates.versionMajorHelper', { v: `${form.versionMajor.trim() || 'N'}.x` })}
            />
          )}
        </Grid>
        <Grid item xs={12} md={5}>{help('dates', 'dates')}</Grid>
      </Grid>
    );
  };

  const renderInstallation = () => (
    <Grid container spacing={3}>
      <Grid item xs={12} md={7}>
        <FormControl fullWidth size="small" sx={{ mb: 2 }}>
          <InputLabel>{t('licenses.create.deploymentType')}</InputLabel>
          <Select label={t('licenses.create.deploymentType')} value={form.deployment_type}
            onChange={(e) => set('deployment_type', e.target.value)}>
            <MenuItem value="on_prem">{t('licenses.create.deploymentOnPrem')}</MenuItem>
            <MenuItem value="cloud">{t('licenses.create.deploymentCloud')}</MenuItem>
            <MenuItem value="hybrid">{t('licenses.create.deploymentHybrid')}</MenuItem>
          </Select>
        </FormControl>
        <Box sx={{ mb: 2 }}>
          <FingerprintFromFile value={form.fingerprint.trim()} onPick={(fp) => set('fingerprint', fp)} />
        </Box>
        <TextField
          label={t('wizard.installation.fingerprint')} fullWidth size="small" required multiline minRows={2}
          value={form.fingerprint} onChange={(e) => set('fingerprint', e.target.value)}
          helperText={t('wizard.installation.fingerprintHelper')}
        />
      </Grid>
      <Grid item xs={12} md={5}>{help('installation', 'installation')}</Grid>
    </Grid>
  );

  const summaryRows: [string, React.ReactNode][] = [
    ...(mode === 'update' && source ? [[t('wizard.summary.replaces'), source.license_id] as [string, React.ReactNode]] : []),
    [t('wizard.summary.customer'), `${form.customer_name} (${form.customer_vat})`],
    [t('wizard.summary.modules'), form.allModules ? t('wizard.modules.allResult') : (
      <Box>
        {Object.entries(moduleDistribution.byApp).map(([appId, codes]) => (
          <Box key={appId} sx={{ mb: 0.5 }}>
            <Typography variant="caption" color="text.secondary">{appName(appId)}</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
              {codes.map((c) => <Chip key={c} size="small" label={moduleLabel(c)} />)}
            </Box>
          </Box>
        ))}
        {moduleDistribution.unknown.map((c) => <Chip key={c} size="small" color="warning" label={c} sx={{ mr: 0.5 }} />)}
      </Box>
    )],
    [t('wizard.summary.maxUsers'), form.max_users],
    [t('wizard.summary.concurrent'), form.limitConcurrent ? form.max_concurrent_users : t('wizard.summary.noLimit')],
    [t('wizard.summary.instances'), form.max_instances],
    [t('wizard.summary.expires'), form.expires_at],
    [t('wizard.summary.maintenance'), maintenance],
    [t('wizard.summary.version'), form.versionMode === 'any' ? t('wizard.dates.versionAny') : maxVersion],
    [t('wizard.summary.deployment'), t(`licenses.create.deployment${form.deployment_type === 'on_prem' ? 'OnPrem' : form.deployment_type === 'cloud' ? 'Cloud' : 'Hybrid'}`)],
    [t('wizard.summary.fingerprint'), <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{form.fingerprint}</Typography>],
  ];

  const renderSummary = () => (
    <Grid container spacing={3}>
      <Grid item xs={12} md={7}>
        <Table size="small">
          <TableBody>
            {summaryRows.map(([label, value]) => (
              <TableRow key={label}>
                <TableCell sx={{ width: '38%', color: 'text.secondary', verticalAlign: 'top' }}>{label}</TableCell>
                <TableCell>{value}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {warnings.map((w) => <Alert key={w} severity="warning" sx={{ mt: 1.5 }}>{w}</Alert>)}
        {mode === 'update' && <Alert severity="info" sx={{ mt: 1.5 }}>{t('wizard.summary.updateNote')}</Alert>}
        {submitError && <Alert severity="error" sx={{ mt: 1.5 }}>{submitError}</Alert>}
      </Grid>
      <Grid item xs={12} md={5}>{help('summary', 'deliver')}</Grid>
    </Grid>
  );

  const renderDone = () => (
    <Box sx={{ textAlign: 'center', py: 2 }}>
      <CheckCircleIcon color="success" sx={{ fontSize: 56 }} />
      <Typography variant="h6" sx={{ mt: 1 }}>
        {mode === 'update' ? t('wizard.done.updatedTitle', { id: issuedId }) : t('wizard.done.title', { id: issuedId })}
      </Typography>
      <Box sx={{ maxWidth: 560, mx: 'auto', textAlign: 'left', mt: 2 }}>
        <Typography variant="subtitle2" gutterBottom>{t('wizard.done.nextSteps')}</Typography>
        <Box component="ol" sx={{ pl: 2.5, m: 0, '& li': { mb: 0.75 } }}>
          {(t('wizard.done.steps', { returnObjects: true }) as string[]).map((s, i) => (
            <Typography component="li" variant="body2" key={i}>{s}</Typography>
          ))}
        </Box>
      </Box>
      {downloadError && <Alert severity="error" sx={{ mt: 2, maxWidth: 560, mx: 'auto' }}>{downloadError}</Alert>}
      <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center', mt: 3, flexWrap: 'wrap' }}>
        <Button variant="contained" startIcon={<DownloadIcon />} onClick={download}>
          {downloaded ? t('wizard.done.downloadAgain') : t('wizard.done.download')}
        </Button>
        <Button variant="outlined" onClick={() => navigate('/licenses')}>{t('wizard.done.toLicenses')}</Button>
        <Button onClick={restart}>{t('wizard.done.another')}</Button>
      </Box>
    </Box>
  );

  const renderStep = () => {
    switch (stepKey) {
      case 'choose': return renderChoose();
      case 'customer': return renderCustomer();
      case 'modules': return renderModules();
      case 'users': return renderUsers();
      case 'dates': return renderDates();
      case 'installation': return renderInstallation();
      default: return renderSummary();
    }
  };

  const title = mode === 'update' ? t('wizard.updateTitle') : t('wizard.newTitle');

  return (
    <PramaLayout pageTitle={title}>
      <PageHeader icon={AutoFixHighIcon} overline={t('wizards.pageTitle')} title={title}
        subtitle={mode === 'update' ? t('wizard.updateSubtitle') : t('wizard.newSubtitle')} />

      {!isAdmin ? (
        <Alert severity="warning">{t('wizard.adminOnly')}</Alert>
      ) : loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>
      ) : loadError ? (
        <Alert severity="error">{loadError}</Alert>
      ) : (
        <Card>
          <CardContent>
            <Stepper activeStep={issuedId ? steps.length : step} alternativeLabel sx={{ mb: 4 }}>
              {steps.map((key) => <Step key={key}><StepLabel>{t(`wizard.steps.${key}`)}</StepLabel></Step>)}
            </Stepper>

            {issuedId ? renderDone() : (
              <>
                <Typography variant="h6" gutterBottom>{t(`wizard.stepTitles.${stepKey}`)}</Typography>
                {renderStep()}
                {showErrors && currentErrors.length > 0 && (
                  <Alert severity="error" sx={{ mt: 2 }}>
                    {currentErrors.map((e) => <div key={e}>{e}</div>)}
                  </Alert>
                )}
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 3 }}>
                  <Button disabled={step === 0 || submitting} onClick={back}>{t('wizard.back')}</Button>
                  {stepKey === 'summary' ? (
                    <Button variant="contained" onClick={requestIssue} disabled={submitting}
                      startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
                      {mode === 'update' ? t('wizard.issueUpdate') : t('wizard.issue')}
                    </Button>
                  ) : (
                    <Button variant="contained" onClick={next}>{t('wizard.next')}</Button>
                  )}
                </Box>
              </>
            )}
          </CardContent>
        </Card>
      )}
      <ExcludedAppsDialog
        open={confirmExcludedOpen}
        apps={excludedApps}
        onCancel={() => { setConfirmExcludedOpen(false); setStep(steps.indexOf('modules')); }}
        onConfirm={() => { setConfirmExcludedOpen(false); issue(); }}
      />
    </PramaLayout>
  );
};

export default LicenseWizardPage;
