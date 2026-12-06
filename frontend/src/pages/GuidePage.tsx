/**
 * Guida all'uso di LicServer. I testi stanno nei file di lingua (guide.sections.*): ogni
 * sezione ha un id usato come ancora (/guide#dates), così le procedure guidate rimandano
 * al punto giusto. L'ancora apre la sezione e la porta in vista.
 */
import React, { useEffect, useState } from 'react';
import {
  Accordion, AccordionDetails, AccordionSummary, Box, Button, Card, CardContent, Chip, Table,
  TableBody, TableCell, TableRow, Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { PramaLayout } from '../components/PramaLayout';
import { PageHeader } from '../components/ui';

// Ordine delle sezioni; i testi sono in guide.sections.<id>
export const GUIDE_SECTIONS = [
  'flow', 'before', 'modules', 'dates', 'users', 'installation', 'deliver', 'update', 'revoke', 'statuses',
] as const;

// Sezioni che hanno una procedura guidata collegata
const SECTION_WIZARD: Partial<Record<(typeof GUIDE_SECTIONS)[number], string>> = {
  before: '/wizards/new-license',
  modules: '/roles',
  dates: '/wizards/new-license',
  users: '/wizards/new-license',
  update: '/wizards/update-license',
};

interface SectionText {
  title: string;
  paragraphs?: string[];
  points?: string[];
  table?: [string, string][];
  note?: string;
}

const GuidePage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const anchor = hash.replace('#', '');
  const [expanded, setExpanded] = useState<string[]>(anchor ? [anchor] : ['flow']);

  useEffect(() => {
    if (!anchor) return;
    setExpanded((prev) => (prev.includes(anchor) ? prev : [...prev, anchor]));
    // dopo l'apertura dell'accordion
    const timer = window.setTimeout(() => {
      document.getElementById(`guide-${anchor}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [anchor]);

  const toggle = (id: string) =>
    setExpanded((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <PramaLayout pageTitle={t('guide.pageTitle')}>
      <PageHeader
        icon={MenuBookIcon}
        title={t('guide.pageTitle')}
        subtitle={t('guide.subtitle')}
        actions={
          <Button variant="contained" startIcon={<AutoFixHighIcon />} onClick={() => navigate('/wizards')}>
            {t('guide.toWizards')}
          </Button>
        }
      />

      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="subtitle2" gutterBottom>{t('guide.contents')}</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {GUIDE_SECTIONS.map((id, i) => (
              <Chip key={id} clickable variant="outlined"
                label={`${i + 1}. ${t(`guide.sections.${id}.title`)}`}
                onClick={() => navigate(`/guide#${id}`)} />
            ))}
          </Box>
        </CardContent>
      </Card>

      {GUIDE_SECTIONS.map((id, i) => {
        const s = t(`guide.sections.${id}`, { returnObjects: true }) as SectionText;
        const wizard = SECTION_WIZARD[id];
        return (
          <Accordion key={id} id={`guide-${id}`} expanded={expanded.includes(id)} onChange={() => toggle(id)}
            sx={{ scrollMarginTop: 80 }}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{`${i + 1}. ${s.title}`}</Typography>
            </AccordionSummary>
            <AccordionDetails>
              {(s.paragraphs || []).map((p, k) => (
                <Typography key={k} variant="body2" paragraph>{p}</Typography>
              ))}
              {s.points && (
                <Box component="ul" sx={{ mt: 0, pl: 2.5, '& li': { mb: 0.75 } }}>
                  {s.points.map((p, k) => <Typography key={k} component="li" variant="body2">{p}</Typography>)}
                </Box>
              )}
              {s.table && (
                <Table size="small" sx={{ mb: 2 }}>
                  <TableBody>
                    {s.table.map(([term, desc]) => (
                      <TableRow key={term}>
                        <TableCell sx={{ fontWeight: 600, width: '28%', verticalAlign: 'top' }}>{term}</TableCell>
                        <TableCell>{desc}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {s.note && (
                <Typography variant="body2" sx={{ p: 1.5, borderRadius: 1, bgcolor: 'action.hover' }}>{s.note}</Typography>
              )}
              {wizard && (
                <Button size="small" sx={{ mt: 1.5 }} startIcon={<AutoFixHighIcon />} onClick={() => navigate(wizard)}>
                  {t(`guide.sections.${id}.action`)}
                </Button>
              )}
            </AccordionDetails>
          </Accordion>
        );
      })}
    </PramaLayout>
  );
};

export default GuidePage;
