# IMPORTANTE — cose da fare: LicServer

**Aggiornato:** 26 dicembre 2026 · **Per:** il team di LicServer

Questo file elenca quello che il team di LicServer deve ancora fare per rispettare le regole comuni della piattaforma PramaIA. Le regole, con il perché e gli esempi, sono in [`PramaIA-AppTemplate/IMPORTANTE_TODO.md`](../PramaIA-AppTemplate/IMPORTANTE_TODO.md): i numeri tra parentesi rimandano lì. Quando un punto è fatto, segnatelo qui.

## Da fare

- [ ] **Nuovo installer** (regola 7). Le correzioni già fatte (sotto) arrivano alle installazioni solo con un nuovo installer: alzare la versione, metterlo nella cartella `installer_output` letta dal pacchetto Platform, e dopo l'installazione svuotare o archiviare in un posto riservato i log vecchi, che contengono ancora i token (verifica: `findstr /S /C:"token=eyJ" *.log` non trova nulla). LicServer non entra nel Copilot né nel pacchetto Platform.
- [ ] **Log e assistenza** (regola 21, decisione del 26/12/2026). Servono:
  - un log di installazione per ogni installazione o aggiornamento (`logs\install-*.log`);
  - il codice della richiesta nei messaggi di errore e in ogni riga del log;
  - in Impostazioni → Assistenza, come ultima scheda: dettaglio di debug a tempo senza riavvio e pacchetto per l'assistenza;
  - la copia facoltativa al syslog, che non blocca mai l'app.

  Copiare dal template, così come sono, i file elencati nella regola. Poi adattare `main.py`, `run_service.py` (o il file
  d'avvio generato da `build-release.ps1`, se l'app ne ha uno), `portal_jwt.py`, `copilot/policy.py`, `apiClient.ts`,
  `SettingsPage.tsx` e l'installer, come descritto lì. Verifica dopo l'installazione:
  - `logs\install-*.log` contiene `[CONTROLLO] Servizio avviato`;
  - il log dell'app inizia con le righe `Avvio |`;
  - il pacchetto si scarica da Impostazioni → Assistenza e non contiene segreti.
- [ ] **Stessa struttura delle altre app** (regola 22, decisione del 26/12/2026).
  - Intestazione con gli stessi pulsanti nello stesso ordine e nessun pulsante proprio.
  - Pagine comuni su `/`, `/settings` e `/guides`.
  - Schede delle Impostazioni in quest'ordine: Utenti, Organigramma, Permessi, Configurazione, Licenza, Backup, Branding,
    Assistenza. Le impostazioni proprie dell'app vanno in Configurazione.

  Confrontare con un'app generata dal template e riportare le differenze. I componenti comuni modificati si propongono
  nel template o si tolgono.

## Già fatto

- [x] Controllo di `aud` nei token del Portal (regola 1): commit `0441b9a`.
- [x] Nessun token nei log (regola 2): `redact_query()` nel middleware, `access_log=False`, test: commit `93c2f32`. In `service_entry.py`.

## Riferimenti

- [`PramaIA-AppTemplate/IMPORTANTE_TODO.md`](../PramaIA-AppTemplate/IMPORTANTE_TODO.md): le regole condivise tra le app
- [`PramaIA-Copilot/docs/SEGNALAZIONE_PERMESSI_E_TOKEN.md`](../PramaIA-Copilot/docs/SEGNALAZIONE_PERMESSI_E_TOKEN.md): segnalazione su permessi e token nei log
- [`PramaIA-SysAdmin2/docs/COPILOT_API.md`](../PramaIA-SysAdmin2/docs/COPILOT_API.md): contratto del catalogo `pramaia-copilot/1`
