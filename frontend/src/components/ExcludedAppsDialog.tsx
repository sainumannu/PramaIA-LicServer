/**
 * Conferma prima di firmare: elenca le app che nella licenza restano senza moduli.
 * Un'app senza moduli riceve una lista vuota, quindi sul Portal del cliente resta bloccata:
 * deve essere una scelta, non una dimenticanza.
 */
import React from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { AppConfig } from '../services/modules';

export function ExcludedAppsDialog({ open, apps, onCancel, onConfirm }: {
  open: boolean; apps: AppConfig[]; onCancel: () => void; onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onClose={onCancel} maxWidth="sm" fullWidth>
      <DialogTitle>{t('licenses.excludedApps.title', { count: apps.length })}</DialogTitle>
      <DialogContent>
        <Typography variant="body2">{t('licenses.excludedApps.intro')}</Typography>
        <Typography component="ul" variant="body2" sx={{ pl: 3, my: 1.5, fontWeight: 600 }}>
          {apps.map((app) => <li key={app.id}>{app.name}</li>)}
        </Typography>
        <Typography variant="body2" color="text.secondary">{t('licenses.excludedApps.consequence')}</Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} autoFocus>{t('licenses.excludedApps.cancel')}</Button>
        <Button onClick={onConfirm} variant="contained" color="warning">{t('licenses.excludedApps.confirm')}</Button>
      </DialogActions>
    </Dialog>
  );
}
