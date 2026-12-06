/** Elenco delle procedure guidate: cosa fanno, cosa serve prima di iniziare, pulsante per avviarle. */
import React from 'react';
import { Box, Button, Card, CardActions, CardContent, Grid, Typography } from '@mui/material';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import KeyIcon from '@mui/icons-material/Key';
import UpgradeIcon from '@mui/icons-material/Upgrade';
import WorkspacesIcon from '@mui/icons-material/Workspaces';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { PramaLayout } from '../components/PramaLayout';
import { PageHeader } from '../components/ui';

const PROCEDURES = [
  { id: 'newLicense', path: '/wizards/new-license', icon: KeyIcon },
  { id: 'updateLicense', path: '/wizards/update-license', icon: UpgradeIcon },
  { id: 'role', path: '/roles?new=1', icon: WorkspacesIcon },
] as const;

const WizardsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <PramaLayout pageTitle={t('wizards.pageTitle')}>
      <PageHeader icon={AutoFixHighIcon} title={t('wizards.pageTitle')} subtitle={t('wizards.subtitle')} />
      <Grid container spacing={3}>
        {PROCEDURES.map(({ id, path, icon: Icon }) => (
          <Grid item xs={12} md={6} lg={4} key={id}>
            <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
              <CardContent sx={{ flex: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                  <Icon color="primary" />
                  <Typography variant="h6">{t(`wizards.items.${id}.title`)}</Typography>
                </Box>
                <Typography variant="body2" color="text.secondary" paragraph>
                  {t(`wizards.items.${id}.description`)}
                </Typography>
                <Typography variant="subtitle2">{t('wizards.youNeed')}</Typography>
                <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 2.5 }}>
                  {(t(`wizards.items.${id}.needs`, { returnObjects: true }) as string[]).map((n, i) => (
                    <Typography key={i} component="li" variant="body2">{n}</Typography>
                  ))}
                </Box>
              </CardContent>
              <CardActions sx={{ px: 2, pb: 2 }}>
                <Button variant="contained" onClick={() => navigate(path)}>{t('wizards.start')}</Button>
              </CardActions>
            </Card>
          </Grid>
        ))}
      </Grid>
    </PramaLayout>
  );
};

export default WizardsPage;
