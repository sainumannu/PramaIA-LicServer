/**
 * Legge il fingerprint dal file esportato dal Portal, così l'operatore non deve cercarlo a mano.
 *
 * Accetta i due file del Portal:
 *  - "Esporta Fingerprint" (GET /api/licenses/fingerprints): elenco di {app_id, app_name, fingerprint, info, error}
 *  - file di richiesta (GET /api/licenses/request-export): {customer, apps: [{app_id, app_name, fingerprint, ...}]}
 *
 * Il fingerprint identifica il server (UUID della macchina, uguale per tutte le app installate
 * lì), quindi di solito nel file c'è un solo valore ripetuto per ogni app: in quel caso si
 * compila subito. Se ci sono più server, si mostrano i valori con le app di ciascuno.
 * Il file si legge nel browser: non viene inviato a nessuno.
 */
import React, { useRef, useState } from 'react';
import { Alert, Box, Button, Chip, Paper, Radio, Typography } from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { useTranslation } from 'react-i18next';

interface FingerprintGroup {
  fingerprint: string;
  apps: string[];
  source?: string;
}

interface ParsedFile {
  groups: FingerprintGroup[];
  missing: string[];
  customer?: { name?: string; vat_or_cf?: string };
}

function parsePortalFile(data: unknown): ParsedFile {
  const entries: any[] = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as any).apps) ? (data as any).apps : [];
  if (entries.length === 0) throw new Error('format');
  const byFp = new Map<string, FingerprintGroup>();
  const missing: string[] = [];
  entries.forEach((e) => {
    if (!e || typeof e !== 'object') return;
    const name = String(e.app_name || e.app_id || '?');
    const fp = typeof e.fingerprint === 'string' ? e.fingerprint.trim() : '';
    if (!fp) { missing.push(name); return; }
    const group = byFp.get(fp) || { fingerprint: fp, apps: [], source: e.info?.fingerprint_source };
    group.apps.push(name);
    byFp.set(fp, group);
  });
  const customer = !Array.isArray(data) ? (data as any).customer : undefined;
  return {
    groups: Array.from(byFp.values()).sort((a, b) => b.apps.length - a.apps.length),
    missing,
    customer: customer && typeof customer === 'object' ? customer : undefined,
  };
}

export const FingerprintFromFile: React.FC<{
  value: string;
  onPick: (fingerprint: string) => void;
}> = ({ value, onPick }) => {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (file: File) => {
    setError(null);
    setParsed(null);
    try {
      const result = parsePortalFile(JSON.parse(await file.text()));
      if (result.groups.length === 0) {
        setError(t('fingerprintFile.noneFound'));
        return;
      }
      setParsed(result);
      if (result.groups.length === 1) onPick(result.groups[0].fingerprint);
    } catch {
      setError(t('fingerprintFile.invalid'));
    }
  };

  return (
    <Box>
      <input
        ref={inputRef} type="file" accept=".json,application/json" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }}
      />
      <Button size="small" variant="outlined" startIcon={<UploadFileIcon />} onClick={() => inputRef.current?.click()}>
        {t('fingerprintFile.button')}
      </Button>

      {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}

      {parsed && parsed.groups.length === 1 && (
        <Alert severity="success" sx={{ mt: 1 }}>
          {t('fingerprintFile.single', { count: parsed.groups[0].apps.length })}
        </Alert>
      )}

      {parsed && parsed.groups.length > 1 && (
        <Box sx={{ mt: 1 }}>
          <Alert severity="info" sx={{ mb: 1 }}>{t('fingerprintFile.multiple', { count: parsed.groups.length })}</Alert>
          {parsed.groups.map((g, i) => (
            <Paper key={g.fingerprint} variant="outlined"
              sx={{ p: 1, mb: 1, display: 'flex', gap: 1, alignItems: 'flex-start', cursor: 'pointer' }}
              onClick={() => onPick(g.fingerprint)}>
              <Radio size="small" checked={value === g.fingerprint} sx={{ p: 0.5 }} />
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {t('fingerprintFile.server', { n: i + 1, count: g.apps.length })}
                </Typography>
                <Typography variant="caption" sx={{ fontFamily: 'monospace', wordBreak: 'break-all', display: 'block' }}>
                  {g.fingerprint}
                </Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                  {g.apps.map((a) => <Chip key={a} size="small" label={a} />)}
                </Box>
              </Box>
            </Paper>
          ))}
        </Box>
      )}

      {parsed && parsed.missing.length > 0 && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {t('fingerprintFile.missing', { apps: parsed.missing.join(', ') })}
        </Alert>
      )}
    </Box>
  );
};

export default FingerprintFromFile;
