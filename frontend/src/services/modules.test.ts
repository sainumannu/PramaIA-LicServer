import { expect, test } from '@jest/globals';
import { AppConfig, appsExcludedByModules, appsWithoutModules } from './modules';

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
