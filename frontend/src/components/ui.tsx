/**
 * Elementi grafici comuni a tutte le pagine: intestazione di pagina ed etichetta di stato.
 * Il resto dell'aspetto (superfici, tabelle, pulsanti) viene dal tema (shared/theme.ts).
 */
import React from 'react';
import { Box, Stack, Typography } from '@mui/material';
import { alpha, Theme } from '@mui/material/styles';

/** Intestazione di pagina: icona su fondo sfumato, titolo, sottotitolo e azioni a destra. */
export function PageHeader({ icon: Icon, title, subtitle, overline, actions }: {
  icon: React.ElementType; title: React.ReactNode; subtitle?: React.ReactNode; overline?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }} sx={{ mb: 3 }}>
      <Stack direction="row" spacing={2} alignItems="center" sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={(theme) => ({
          width: 48, height: 48, borderRadius: 3, display: 'grid', placeItems: 'center', color: '#fff', flexShrink: 0,
          background: `linear-gradient(135deg, ${theme.palette.primary.main}, ${theme.palette.secondary.main})`,
          boxShadow: `0 6px 18px ${alpha(theme.palette.primary.main, 0.35)}`,
        })}>
          <Icon />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          {overline && (
            <Typography variant="overline" sx={{ color: 'text.secondary', display: 'block', lineHeight: 1.4 }}>
              {overline}
            </Typography>
          )}
          <Typography variant="h4">{title}</Typography>
          {subtitle && <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25 }}>{subtitle}</Typography>}
        </Box>
      </Stack>
      {actions && <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>{actions}</Stack>}
    </Stack>
  );
}

export type Tone = 'success' | 'warning' | 'error' | 'info' | 'primary' | 'neutral';

const toneColor = (theme: Theme, tone: Tone) =>
  tone === 'neutral' ? theme.palette.text.secondary : theme.palette[tone].main;

/** Da colore MUI (success, error, default...) a tono dell'etichetta. */
export const toneOf = (color: string | undefined): Tone =>
  (['success', 'warning', 'error', 'info', 'primary'] as string[]).includes(color || '') ? color as Tone : 'neutral';

/** Etichetta di stato leggera: puntino colorato e testo su fondo tenue. */
export function StatusPill({ tone, label, icon, title }: {
  tone: Tone; label: React.ReactNode; icon?: React.ReactNode; title?: string;
}) {
  return (
    <Box component="span" title={title} sx={(theme) => ({
      display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.375, borderRadius: 99,
      fontSize: 12.5, fontWeight: 600, lineHeight: 1.6, whiteSpace: 'nowrap', verticalAlign: 'middle',
      color: toneColor(theme, tone), bgcolor: alpha(toneColor(theme, tone), 0.12),
    })}>
      {icon ?? <Box component="span" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: 'currentColor' }} />}
      {label}
    </Box>
  );
}

