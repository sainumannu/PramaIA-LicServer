# IMPORTANTE — cose da fare: LicServer

**Aggiornato:** 15 novembre 2026 · **Per:** il team di LicServer

Questo file elenca quello che il team di LicServer deve ancora fare per rispettare le regole comuni della piattaforma PramaIA. Le regole, con il perché e gli esempi, sono in [`PramaIA-AppTemplate/IMPORTANTE_TODO.md`](../PramaIA-AppTemplate/IMPORTANTE_TODO.md): i numeri tra parentesi rimandano lì. Quando un punto è fatto, segnatelo qui.

## Da fare

- [ ] **Nuovo installer** (regola 7). Le correzioni già fatte (sotto) arrivano alle installazioni solo con un nuovo installer: alzare la versione, metterlo nella cartella `installer_output` letta dal pacchetto Platform, e dopo l'installazione svuotare o archiviare in un posto riservato i log vecchi, che contengono ancora i token (verifica: `findstr /S /C:"token=eyJ" *.log` non trova nulla). LicServer non entra nel Copilot né nel pacchetto Platform.

## Già fatto

- [x] Controllo di `aud` nei token del Portal (regola 1): commit `0441b9a`.
- [x] Nessun token nei log (regola 2): `redact_query()` nel middleware, `access_log=False`, test: commit `93c2f32`. In `service_entry.py`.

## Riferimenti

- [`PramaIA-AppTemplate/IMPORTANTE_TODO.md`](../PramaIA-AppTemplate/IMPORTANTE_TODO.md): le regole condivise tra le app
- [`PramaIA-Copilot/docs/SEGNALAZIONE_PERMESSI_E_TOKEN.md`](../PramaIA-Copilot/docs/SEGNALAZIONE_PERMESSI_E_TOKEN.md): segnalazione su permessi e token nei log
- [`PramaIA-SysAdmin2/docs/COPILOT_API.md`](../PramaIA-SysAdmin2/docs/COPILOT_API.md): contratto del catalogo `pramaia-copilot/1`
