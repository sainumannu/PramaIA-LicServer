/**
 * Ruoli: gruppi di moduli (di una o più app) da abilitare insieme in una licenza.
 * L'editor mostra i moduli raggruppati per app, con filtro per app e ricerca testuale,
 * così non serve scorrere un unico elenco lunghissimo di codici.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Card, CardContent, Checkbox, Chip, CircularProgress,
  Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControlLabel, Grid, IconButton,
  InputAdornment, Paper, Stack, Switch, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import SearchIcon from '@mui/icons-material/Search';
import WorkspacesIcon from '@mui/icons-material/Workspaces';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { PramaLayout } from '../components/PramaLayout';
import { PageHeader } from '../components/ui';
import { authGuard } from '../services/authGuard';
import {
  AppConfig, ModuleCatalogEntry, Role, RoleModule, appsForRoles, fetchApps, isWholeApp, moduleKey, pickLocalized, rolesApi,
} from '../services/modules';

interface EditorState {
  id?: number;
  name: string;
  description: string;
  selected: Set<string>; // chiavi "app_id::code"
}

const emptyEditor = (): EditorState => ({ name: '', description: '', selected: new Set() });

const splitKey = (key: string): RoleModule => {
  const [app_id, code] = key.split('::');
  return { app_id, code };
};

const RolesPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const isAdmin = !!authGuard.getCurrentUser()?.is_admin;

  const [roles, setRoles] = useState<Role[]>([]);
  const [apps, setApps] = useState<AppConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [saving, setSaving] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [appFilter, setAppFilter] = useState<AppConfig[]>([]);
  const [search, setSearch] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [toDelete, setToDelete] = useState<Role | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rolesData, appsData] = await Promise.all([rolesApi.list(), fetchApps()]);
      setRoles(rolesData);
      setApps(appsData.apps);
    } catch (err: any) {
      setError(err.message || t('roles.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const appName = useCallback(
    (appId: string) => apps.find((a) => a.id === appId)?.name || appId,
    [apps],
  );

  const roleApps = useMemo(
    () => appsForRoles(apps).sort((a, b) => a.name.localeCompare(b.name)),
    [apps],
  );
  const appsNotRead = roleApps.filter((a) => a.modules_known === false && isWholeApp(a, a.modules)).length;

  const catalogEntry = (app: AppConfig, code: string): ModuleCatalogEntry | undefined =>
    (app.modules_catalog || []).find((e) => e.code === code);

  // ---- Editor ----
  const openEditor = (role?: Role) => {
    setEditor(role
      ? { id: role.id, name: role.name, description: role.description || '', selected: new Set(role.modules.map(moduleKey)) }
      : emptyEditor());
    setEditorError(null);
    setAppFilter([]);
    setSearch('');
    setOnlySelected(false);
  };

  // /roles?new=1 (dalle procedure guidate): apre subito l'editor di un nuovo ruolo
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('new') === '1' && isAdmin && !loading) {
      openEditor();
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, isAdmin, loading]);

  const toggleKeys = (keys: string[], on: boolean) => {
    setEditor((prev) => {
      if (!prev) return prev;
      const selected = new Set(prev.selected);
      keys.forEach((k) => (on ? selected.add(k) : selected.delete(k)));
      return { ...prev, selected };
    });
  };

  // App e moduli visibili con i filtri correnti
  const visibleApps = useMemo(() => {
    if (!editor) return [];
    const term = search.trim().toLowerCase();
    const filtered = appFilter.length ? roleApps.filter((a) => appFilter.some((f) => f.id === a.id)) : roleApps;
    return filtered
      .map((app) => {
        const codes = app.modules.filter((code) => {
          if (onlySelected && !editor.selected.has(`${app.id}::${code}`)) return false;
          if (!term) return true;
          const entry = catalogEntry(app, code);
          const text = [code, pickLocalized(entry?.name, i18n.language), pickLocalized(entry?.description, i18n.language), app.name]
            .filter(Boolean).join(' ').toLowerCase();
          return text.includes(term);
        });
        return { app, codes };
      })
      .filter(({ codes }) => codes.length > 0);
  }, [editor, appFilter, roleApps, search, onlySelected, i18n.language]);

  // Moduli del ruolo che non sono più nel catalogo (app non raggiungibile o modulo rimosso):
  // restano nel ruolo finché l'operatore non li toglie, non spariscono in silenzio.
  const orphanKeys = useMemo(() => {
    if (!editor) return [];
    const known = new Set(roleApps.flatMap((a) => a.modules.map((c) => `${a.id}::${c}`)));
    return Array.from(editor.selected).filter((k: string) => !known.has(k)).sort();
  }, [editor, roleApps]);

  const selectedAppsCount = editor ? new Set(Array.from<string>(editor.selected).map((k) => splitKey(k).app_id)).size : 0;

  const saveEditor = async () => {
    if (!editor) return;
    if (!editor.name.trim()) { setEditorError(t('roles.editor.nameRequired')); return; }
    if (editor.selected.size === 0) { setEditorError(t('roles.editor.modulesRequired')); return; }
    setSaving(true);
    setEditorError(null);
    const payload = {
      name: editor.name.trim(),
      description: editor.description.trim() || undefined,
      modules: Array.from(editor.selected).sort().map(splitKey),
    };
    try {
      if (editor.id) await rolesApi.update(editor.id, payload);
      else await rolesApi.create(payload);
      setSuccess(t(editor.id ? 'roles.updated' : 'roles.created', { name: payload.name }));
      setEditor(null);
      load();
    } catch (err: any) {
      setEditorError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      await rolesApi.remove(toDelete.id);
      setSuccess(t('roles.deleted', { name: toDelete.name }));
      setToDelete(null);
      load();
    } catch (err: any) {
      setError(err.message);
      setToDelete(null);
    }
  };

  // ---- Render ----
  const moduleLabel = (app: AppConfig, code: string) => {
    const entry = catalogEntry(app, code);
    const whole = !entry && code === app.id;
    const toCheck = app.modules_known === false;
    const name = whole
      ? t(toCheck ? 'licenses.create.wholeAppToCheck' : 'licenses.create.wholeApp')
      : pickLocalized(entry?.name, i18n.language);
    const description = whole
      ? t(toCheck ? 'roles.editor.wholeAppUnverified' : 'licenses.create.wholeAppHelper')
      : pickLocalized(entry?.description, i18n.language);
    return (
      <Box sx={{ py: 0.25 }}>
        <Typography variant="body2" component="span">
          {name ? <><strong>{name}</strong> <Typography component="span" variant="caption" color="text.secondary">({code})</Typography></> : <strong>{code}</strong>}
        </Typography>
        {description && (
          <Typography variant="caption" color="text.secondary" display="block" sx={{ lineHeight: 1.3 }}>
            {description}
          </Typography>
        )}
      </Box>
    );
  };

  const rolesAppChips = (role: Role) => {
    const counts: Record<string, number> = {};
    role.modules.forEach((m) => { counts[m.app_id] = (counts[m.app_id] || 0) + 1; });
    return Object.entries(counts)
      .sort(([a], [b]) => appName(a).localeCompare(appName(b)))
      .map(([appId, n]) => <Chip key={appId} size="small" variant="outlined" label={`${appName(appId)} · ${isWholeApp(apps.find((a) => a.id === appId), role.modules.filter((m) => m.app_id === appId).map((m) => m.code)) ? t('licenses.create.wholeApp') : n}`} />);
  };

  return (
    <PramaLayout pageTitle={t('roles.pageTitle')}>
      <PageHeader
        icon={WorkspacesIcon}
        title={t('roles.pageTitle')}
        subtitle={t('roles.subtitle')}
        actions={isAdmin && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => openEditor()}>
            {t('roles.newRole')}
          </Button>
        )}
      />

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>{success}</Alert>}

      <Card>
        <CardContent>
          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>
          ) : roles.length === 0 ? (
            <Box sx={{ py: 6, textAlign: 'center' }}>
              <Typography color="text.secondary">{t('roles.empty')}</Typography>
            </Box>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('roles.table.name')}</TableCell>
                    <TableCell>{t('roles.table.apps')}</TableCell>
                    <TableCell align="right">{t('roles.table.modules')}</TableCell>
                    {isAdmin && <TableCell align="right">{t('common.actions')}</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {roles.map((role) => (
                    <TableRow key={role.id} hover>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>{role.name}</Typography>
                        {role.description && <Typography variant="caption" color="text.secondary">{role.description}</Typography>}
                      </TableCell>
                      <TableCell>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>{rolesAppChips(role)}</Box>
                      </TableCell>
                      <TableCell align="right">{role.modules.length}</TableCell>
                      {isAdmin && (
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Tooltip title={t('roles.edit')}>
                            <IconButton size="small" onClick={() => openEditor(role)}><EditIcon fontSize="small" /></IconButton>
                          </Tooltip>
                          <Tooltip title={t('roles.delete')}>
                            <IconButton size="small" color="error" onClick={() => setToDelete(role)}><DeleteIcon fontSize="small" /></IconButton>
                          </Tooltip>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {/* Editor */}
      <Dialog open={!!editor} onClose={() => !saving && setEditor(null)} maxWidth="lg" fullWidth>
        <DialogTitle>{editor?.id ? t('roles.editor.editTitle') : t('roles.editor.newTitle')}</DialogTitle>
        <DialogContent dividers>
          {editor && (
            <Stack spacing={2}>
              {editorError && <Alert severity="error">{editorError}</Alert>}
              <Grid container spacing={2}>
                <Grid item xs={12} md={4}>
                  <TextField
                    label={t('roles.editor.name')} size="small" fullWidth required autoFocus
                    value={editor.name}
                    onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                  />
                </Grid>
                <Grid item xs={12} md={8}>
                  <TextField
                    label={t('roles.editor.description')} size="small" fullWidth
                    value={editor.description}
                    onChange={(e) => setEditor({ ...editor, description: e.target.value })}
                  />
                </Grid>
              </Grid>

              <Divider />

              {/* Filtri */}
              <Grid container spacing={2} alignItems="center">
                <Grid item xs={12} md={5}>
                  <Autocomplete
                    multiple size="small"
                    options={roleApps}
                    value={appFilter}
                    onChange={(_, value) => setAppFilter(value)}
                    getOptionLabel={(a) => a.name}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    renderInput={(params) => <TextField {...params} label={t('roles.editor.filterApps')} placeholder={appFilter.length ? '' : t('roles.editor.allApps')} />}
                  />
                </Grid>
                <Grid item xs={12} md={4}>
                  <TextField
                    size="small" fullWidth
                    label={t('roles.editor.search')}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
                  />
                </Grid>
                <Grid item xs={12} md={3}>
                  <FormControlLabel
                    control={<Switch checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} />}
                    label={t('roles.editor.onlySelected')}
                  />
                </Grid>
              </Grid>

              <Typography variant="body2" color="text.secondary">
                {t('roles.editor.summary', { modules: editor.selected.size, apps: selectedAppsCount })}
                {appsNotRead > 0 && ` · ${t('roles.editor.appsWithoutCatalog', { count: appsNotRead })}`}
              </Typography>

              {/* Moduli per app */}
              {visibleApps.length === 0 && orphanKeys.length === 0 && (
                <Alert severity="info">{roleApps.length === 0 ? t('roles.editor.noCatalog') : t('roles.editor.noMatch')}</Alert>
              )}
              <Stack spacing={1.5}>
                {visibleApps.map(({ app, codes }) => {
                  const keys = codes.map((c) => `${app.id}::${c}`);
                  const allAppKeys = app.modules.map((c) => `${app.id}::${c}`);
                  const nSelected = allAppKeys.filter((k) => editor.selected.has(k)).length;
                  const visibleSelected = keys.filter((k) => editor.selected.has(k)).length;
                  return (
                    <Paper key={app.id} variant="outlined" sx={{ p: 1.5 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Checkbox
                          size="small"
                          checked={visibleSelected === keys.length}
                          indeterminate={visibleSelected > 0 && visibleSelected < keys.length}
                          onChange={(e) => toggleKeys(keys, e.target.checked)}
                          inputProps={{ 'aria-label': t('roles.editor.selectAllOf', { app: app.name }) }}
                        />
                        <Typography variant="subtitle2" sx={{ flex: 1 }}>{app.name}</Typography>
                        <Chip size="small" label={`${nSelected} / ${app.modules.length}`} color={nSelected ? 'primary' : 'default'} variant={nSelected ? 'filled' : 'outlined'} />
                      </Box>
                      <Grid container spacing={0.5} sx={{ pl: 4.5 }}>
                        {codes.map((code) => {
                          const key = `${app.id}::${code}`;
                          return (
                            <Grid item xs={12} sm={6} md={4} key={key}>
                              <FormControlLabel
                                sx={{ alignItems: 'flex-start', m: 0 }}
                                control={<Checkbox size="small" sx={{ pt: 0.5 }} checked={editor.selected.has(key)} onChange={(e) => toggleKeys([key], e.target.checked)} />}
                                label={moduleLabel(app, code)}
                              />
                            </Grid>
                          );
                        })}
                      </Grid>
                    </Paper>
                  );
                })}

                {orphanKeys.length > 0 && (
                  <Paper variant="outlined" sx={{ p: 1.5, borderColor: 'warning.main' }}>
                    <Typography variant="subtitle2">{t('roles.editor.orphansTitle')}</Typography>
                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                      {t('roles.editor.orphansHelp')}
                    </Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                      {orphanKeys.map((k) => {
                        const m = splitKey(k);
                        return <Chip key={k} size="small" color="warning" variant="outlined" label={`${appName(m.app_id)} · ${m.code}`} onDelete={() => toggleKeys([k], false)} />;
                      })}
                    </Box>
                  </Paper>
                )}
              </Stack>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditor(null)} disabled={saving}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={saveEditor} disabled={saving}>
            {saving ? <CircularProgress size={20} /> : t('roles.editor.save')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Conferma cancellazione */}
      <Dialog open={!!toDelete} onClose={() => setToDelete(null)}>
        <DialogTitle>{t('roles.deleteTitle')}</DialogTitle>
        <DialogContent>
          <Typography>{t('roles.deleteConfirm', { name: toDelete?.name })}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setToDelete(null)}>{t('common.cancel')}</Button>
          <Button color="error" variant="contained" onClick={confirmDelete}>{t('roles.delete')}</Button>
        </DialogActions>
      </Dialog>
    </PramaLayout>
  );
};

export default RolesPage;
