/**
 * Menu laterale dell'app (stesso schema di HelpDesk e VideoSorveglianza): voci con icona,
 * voce attiva evidenziata. Su schermi stretti viene mostrato in un cassetto aperto dal
 * pulsante nell'header (vedi PramaLayout).
 */
import React from 'react';
import { Box, Divider, List, ListItemButton, ListItemIcon, ListItemText, ListSubheader } from '@mui/material';
import DashboardIcon from '@mui/icons-material/Dashboard';
import KeyIcon from '@mui/icons-material/Key';
import BusinessIcon from '@mui/icons-material/Business';
import WorkspacesIcon from '@mui/icons-material/Workspaces';
import SettingsIcon from '@mui/icons-material/Settings';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { canAccessSettings } from '../services/authGuard';

export const SIDEBAR_WIDTH = 240;

interface SidebarItem {
  path: string;
  label: string;
  icon: React.ReactNode;
  /** Mostra un separatore prima della voce. */
  separatorBefore?: boolean;
  /** Titolo di sezione mostrato prima della voce. */
  sectionBefore?: string;
}

export const AppSidebar: React.FC<{ onNavigate?: () => void }> = ({ onNavigate }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const items: SidebarItem[] = [
    { path: '/', label: t('header.nav.home'), icon: <DashboardIcon fontSize="small" /> },
    { path: '/licenses', label: t('header.nav.licenses'), icon: <KeyIcon fontSize="small" /> },
    { path: '/customers', label: t('header.nav.customers'), icon: <BusinessIcon fontSize="small" /> },
    { path: '/roles', label: t('header.nav.roles'), icon: <WorkspacesIcon fontSize="small" /> },
    { path: '/guide', label: t('header.nav.guide'), icon: <MenuBookIcon fontSize="small" />, separatorBefore: true, sectionBefore: t('header.nav.helpSection') },
    { path: '/wizards', label: t('header.nav.wizards'), icon: <AutoFixHighIcon fontSize="small" /> },
  ];
  if (canAccessSettings()) {
    items.push({ path: '/settings', label: t('header.settings'), icon: <SettingsIcon fontSize="small" />, separatorBefore: true });
  }

  const isActive = (path: string) => (path === '/' ? pathname === '/' : pathname.startsWith(path));

  return (
    <Box component="nav" aria-label={t('header.nav.ariaLabel')} sx={{ width: SIDEBAR_WIDTH, py: 1 }}>
      <List dense disablePadding>
        {items.map((item) => {
          const active = isActive(item.path);
          return (
            <React.Fragment key={item.path}>
              {item.separatorBefore && <Divider sx={{ my: 0.5 }} />}
              {item.sectionBefore && (
                <ListSubheader disableSticky sx={{ lineHeight: '32px', bgcolor: 'transparent' }}>{item.sectionBefore}</ListSubheader>
              )}
              <ListItemButton
                selected={active}
                aria-current={active ? 'page' : undefined}
                onClick={() => { navigate(item.path); onNavigate?.(); }}
              >
                <ListItemIcon sx={{ minWidth: 36, color: active ? 'primary.main' : 'inherit' }}>{item.icon}</ListItemIcon>
                <ListItemText primary={item.label} primaryTypographyProps={{ fontWeight: active ? 700 : 500 }} />
              </ListItemButton>
            </React.Fragment>
          );
        })}
      </List>
    </Box>
  );
};

export default AppSidebar;
