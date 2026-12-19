import { expect, test } from '@jest/globals';
import { AppConfig, appsForRoles, appsExcludedByModules, appsWithoutModules, distributeModules, withWholeAppModules } from './modules';

const app = (id: string, modules: string[]): AppConfig => ({ id, name: id, modules });
const apps = [
  app('helpdesk', ['tickets', 'reports']),
  app('intellipa', ['atti']),
  app('oracle', []),
  app('pramaia-licserver', []),
];
const ids = (list: AppConfig[]) => list.map((a) => a.id);

test('solo moduli HelpDesk: le altre app risultano escluse, LicServer non conta', () => {
  expect(ids(appsExcludedByModules(['tickets'], apps))).toEqual(['intellipa', 'oracle']);
});

test('il modulo generico di un\'app basta a includerla', () => {
  expect(ids(appsExcludedByModules(['tickets', 'atti', 'oracle'], apps))).toEqual([]);
});

test('"*" non esclude nessuna app', () => {
  expect(appsExcludedByModules(['*'], apps)).toEqual([]);
});

test('multi-app: avvisa per app non spuntate o senza moduli, non per quelle disattivate a mano', () => {
  expect(ids(appsWithoutModules(apps, {
    helpdesk: { enabled: true, modules: [] },
    intellipa: { enabled: false, modules: [] },
  }))).toEqual(['helpdesk', 'oracle']);
});

test('app inclusa senza catalogo: riceve il modulo generico e non risulta esclusa', () => {
  const result = withWholeAppModules({
    helpdesk: { enabled: true, modules: [] },
    oracle: { enabled: true, modules: [] },
    sconosciuta: { enabled: true, modules: [] },
  }, apps);
  expect(result.oracle.modules).toEqual(['oracle']);
  // helpdesk ha dei moduli: se non ne scegli nessuno resta senza, e l'avviso compare
  expect(result.helpdesk.modules).toEqual([]);
  expect(result.sconosciuta.modules).toEqual([]);
  expect(ids(appsWithoutModules(apps, result))).toEqual(['helpdesk', 'intellipa']);
});

test('app senza catalogo con moduli già in licenza, o disattivata: resta com\'era', () => {
  const kept = { oracle: { enabled: true, modules: ['vecchio'] }, intellipa: { enabled: true, modules: ['atti'] } };
  expect(withWholeAppModules(kept, apps)).toEqual(kept);
  const off = { oracle: { enabled: false, modules: [] } };
  expect(withWholeAppModules(off, apps)).toEqual(off);
});

test('ruoli: le app senza catalogo offrono il modulo generico, LicServer no', () => {
  const offered = appsForRoles(apps);
  expect(offered.map((a) => [a.id, a.modules])).toEqual([
    ['helpdesk', ['tickets', 'reports']], ['intellipa', ['atti']], ['oracle', ['oracle']],
  ]);
  // scelta in un ruolo, l'app finisce nella licenza e non risulta esclusa
  expect(distributeModules(['oracle'], apps)).toEqual({ byApp: { oracle: ['oracle'] }, unknown: [] });
  expect(ids(appsExcludedByModules(['oracle'], apps))).toEqual(['helpdesk', 'intellipa']);
});
