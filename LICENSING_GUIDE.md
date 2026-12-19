# Guida al Sistema di Licenze PramaIA

Questa guida descrive tutte le modalità di utilizzo del sistema di licenze PramaIA-LicServer.

---

## 📋 Indice

1. [Panoramica](#panoramica)
2. [Struttura della Licenza](#struttura-della-licenza)
3. [Stessi limiti per tutte le app](#stessi-limiti-per-tutte-le-app)
4. [App senza moduli](#app-senza-moduli-app-intera) e [Limiti diversi per ogni app](#limiti-diversi-per-ogni-app)
5. [Limiti e Entitlements](#limiti-e-entitlements)
6. [Stati della Licenza](#stati-della-licenza)
7. [Tipi di Deployment](#tipi-di-deployment)
8. [Fingerprint Binding (Anti-Pirateria)](#-fingerprint-binding-anti-pirateria)
9. [Flussi Operativi](#flussi-operativi)
10. [API Endpoints](#api-endpoints)
11. [Esempi Pratici](#esempi-pratici)

---

## Panoramica

Una licenza può coprire una o più app. Ci sono due modalità, che si scelgono con l'interruttore
**Limiti diversi per ogni app** nella finestra di creazione della licenza:

| Modalità | Uso Consigliato | Caratteristiche |
|----------|-----------------|-----------------|
| **Stessi limiti per tutte le app** (interruttore spento) | La maggior parte dei clienti | Un solo elenco di moduli, un solo limite di utenti e istanze (`max_users`, `max_instances`) |
| **Limiti diversi per ogni app** (interruttore acceso) | Contratti con numeri diversi da app ad app | Moduli, utenti per ruolo e istanze scelti app per app, più i limiti globali |

In entrambe ogni app riceve solo i propri moduli.

---

## Struttura della Licenza

Una licenza completa contiene:

```json
{
  "license": {
    "license_id": "LIC-PA-2026-XXXX",
    "customer": { "name": "...", "vat_or_cf": "..." },
    "entitlements": { ... },        // Limiti comuni
    "apps_entitlements": { ... },   // Moduli e limiti di ogni app
    "global_limits": { ... },       // Limiti globali
    "environment": { ... },
    "validity": { ... },
    "status": "active"
  },
  "signature": "...",
  "signed_at": "2026-03-28T...",
  "key_fingerprint": "...",
  "algorithm": "RSA-SHA256"
}
```

---

## Stessi limiti per tutte le app

### Quando usarla
- Licenza per una o più app con gli stessi limiti di utenti e istanze
- Esempio: "HelpDesk e IntelliPA, 50 utenti"

### Campi `entitlements`

| Campo | Tipo | Descrizione |
|-------|------|-------------|
| `modules` | `string[]` | Moduli abilitati (es. `["albo", "protocollo"]`) |
| `max_users` | `int` | Numero massimo di utenti totali |
| `max_instances` | `int` | Numero massimo di installazioni |
| `max_version` | `string?` | Versione massima consentita (es. `"2.x"`) |
| `max_concurrent_users` | `int?` | Utenti contemporanei. Se manca, nessun limite |

### Come vengono divisi i moduli

All'emissione LicServer assegna ogni modulo scelto alle app che lo hanno nel proprio catalogo:

- un codice presente in più app va a ciascuna di esse;
- un codice che non esiste in nessuna app blocca l'emissione;
- un'app per cui non è stato scelto nessun modulo resta esclusa: prima di firmare, l'interfaccia
  elenca queste app e chiede conferma.

Nel file firmato la divisione compare in `apps_entitlements`, con gli stessi limiti ripetuti per ogni
app, ed `entitlements.modules` è vuoto.

Restano con un solo elenco, valido per tutte le app, le licenze con `"*"` (tutti i moduli) e quelle
emesse prima di questa divisione. Per dividere i moduli di una licenza vecchia bisogna riemetterla
con **Aggiorna**.

### Esempio di richiesta

```json
{
  "entitlements": {
    "modules": ["albo", "protocollo", "notifiche"],
    "max_users": 50,
    "max_instances": 2,
    "max_version": "3.x"
  }
}
```

---

## App senza moduli ("App intera")

Un'app non divisa in moduli si licenzia per intero: nella licenza riceve il suo **modulo generico**,
cioè il codice uguale all'identificativo dell'app. Con gli stessi limiti per tutte le app si sceglie
"App intera" in un ruolo; con limiti diversi basta spuntare l'app.

Se compare **"App intera (da verificare)"**, LicServer non ha mai letto l'elenco dei moduli
(`GET /api/license/modules`): prima di emettere controlla che l'app non ne abbia. Se ne ha, il modulo
generico può non bastare ad abilitarla.

---

## Limiti diversi per ogni app

### Quando usarla
- Limiti diversi da app ad app, per esempio "HelpDesk 50 utenti, IntelliPA 5"
- Limiti diversi per ruolo utente
- Stesso codice modulo presente in più app, da abilitare solo in alcune

### Struttura `apps_entitlements`

```json
{
  "apps_entitlements": {
    "<app_id>": {
      "enabled": true,
      "modules": ["modulo1", "modulo2"],
      "users": {
        "admin": 5,
        "standard": 45,
        "viewer": 100
      },
      "max_instances": 3,
      "features": {
        "advanced_reports": true,
        "api_access": true
      }
    }
  }
}
```

### Campi per App

| Campo | Tipo | Descrizione |
|-------|------|-------------|
| `enabled` | `bool` | Se l'app è abilitata nella licenza |
| `modules` | `string[]` | Moduli abilitati per questa app |
| `users` | `object` | Limiti utenti per ruolo |
| `max_instances` | `int` | Istanze massime per questa app |
| `features` | `object?` | Feature flags app-specifici |

### Ruoli Utente Predefiniti

| Ruolo | Descrizione | Permessi Tipici |
|-------|-------------|-----------------|
| `admin` | Amministratori | Accesso completo, configurazione |
| `standard` | Utenti operativi | Lettura/scrittura dati |
| `viewer` | Utenti in sola lettura | Solo visualizzazione |

> **Nota**: È possibile aggiungere ruoli custom. Il valore `-1` indica "illimitato".

Se un ruolo è illimitato, anche il totale utenti dell'app e della licenza lo è: nel file firmato
`max_users` vale il limite globale `max_total_users`, se impostato, altrimenti `999999`.

---

## Limiti e Entitlements

### Limiti Globali (`global_limits`)

Applica restrizioni a tutto il sistema, indipendentemente dalle singole app:

```json
{
  "global_limits": {
    "max_total_users": 500,
    "max_concurrent_sessions": 100,
    "max_tenants": 5,
    "max_api_calls_per_day": 10000
  }
}
```

| Limite | Descrizione |
|--------|-------------|
| `max_total_users` | Utenti totali su tutte le app |
| `max_concurrent_sessions` | Sessioni attive contemporanee |
| `max_tenants` | Tenant/organizzazioni separate |
| `max_api_calls_per_day` | Rate limiting API giornaliero |

### Gerarchia dei Limiti

```
┌─────────────────────────────────────┐
│         GLOBAL LIMITS               │
│   (max_total_users: 500)            │
├─────────────────────────────────────┤
│  App A          │  App B            │
│  users: 200     │  users: 300       │
│  instances: 3   │  instances: 5     │
└─────────────────────────────────────┘
```

Il sistema valida **entrambi** i livelli: prima i limiti per-app, poi quelli globali.

---

## Stati della Licenza

| Stato | Codice | Descrizione |
|-------|--------|-------------|
| 🟡 **Pending** | `pending` | Richiesta di attivazione in attesa |
| 🟢 **Active** | `active` | Licenza valida e operativa |
| 🔴 **Expired** | `expired` | Periodo di validità terminato |
| ⛔ **Revoked** | `revoked` | Revocata manualmente (es. mancato pagamento) |
| ⚪ **Deactivated** | `deactivated` | Disattivata dal cliente |
| 🟠 **Suspended** | `suspended` | Sospesa temporaneamente |

### Transizioni di Stato

```
┌─────────┐    Approvazione    ┌────────┐
│ PENDING │ ────────────────▶ │ ACTIVE │
└─────────┘                    └────────┘
                                   │
         ┌─────────────────────────┼─────────────────────────┐
         │                         │                         │
         ▼                         ▼                         ▼
   ┌──────────┐            ┌─────────────┐           ┌─────────────┐
   │ EXPIRED  │            │ DEACTIVATED │           │  REVOKED    │
   │ (auto)   │            │ (cliente)   │           │  (admin)    │
   └──────────┘            └─────────────┘           └─────────────┘
```

---

## Tipi di Deployment

| Tipo | Codice | Descrizione |
|------|--------|-------------|
| **On-Premise** | `on_prem` | Installazione locale presso il cliente |
| **Cloud** | `cloud` | Servizio SaaS gestito |
| **Hybrid** | `hybrid` | Combinazione on-prem + cloud |

Il tipo di deployment può influenzare:
- Validazione del fingerprint
- Modalità di heartbeat
- Requisiti di connettività

---

## 🔒 Fingerprint Binding (Anti-Pirateria)

Il fingerprint lega una licenza a uno specifico ambiente, impedendo che venga usata su macchine diverse.

### Come Funziona

1. **Cliente genera fingerprint** del suo server/ambiente
2. **Cliente invia fingerprint** all'admin (email, ticket, form)
3. **Admin inserisce fingerprint** nel form di creazione licenza
4. **Licenza emessa** con fingerprint legato
5. **Validazione runtime** richiede fingerprint corrispondente

### Generazione Fingerprint (Lato Client)

Il client deve generare un hash unico basato su caratteristiche hardware:

```python
import hashlib
import platform
import uuid

def generate_fingerprint() -> str:
    """Genera fingerprint unico per l'ambiente."""
    components = [
        platform.node(),              # hostname
        platform.machine(),           # architettura (x86_64, ARM, etc.)
        str(uuid.getnode()),          # MAC address della NIC primaria
        platform.system(),            # OS (Windows, Linux, etc.)
        # Opzionale per maggiore sicurezza:
        # - Serial number disco
        # - ID motherboard
        # - CPU ID
    ]
    raw = "|".join(components)
    return hashlib.sha256(raw.encode()).hexdigest()[:32]

# Esempio output: "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6"
```

```javascript
// Node.js
const crypto = require('crypto');
const os = require('os');

function generateFingerprint() {
  const components = [
    os.hostname(),
    os.arch(),
    os.platform(),
    os.networkInterfaces()['eth0']?.[0]?.mac || 'unknown'
  ];
  return crypto.createHash('sha256')
    .update(components.join('|'))
    .digest('hex')
    .substring(0, 32);
}
```

### Validazione con Fingerprint

Quando l'app client valida la licenza, **deve** includere il fingerprint:

```json
// POST /api/licenses/validate
{
  "license_id": "LIC-PA-2026-XXXX",
  "fingerprint": "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6"
}
```

**Risposte possibili:**

| Scenario | Response |
|----------|----------|
| ✅ Fingerprint corrisponde | `{"valid": true, ...}` |
| ❌ Fingerprint mancante | `{"valid": false, "message": "Fingerprint required"}` |
| ❌ Fingerprint diverso | `{"valid": false, "message": "Fingerprint mismatch"}` |

### Licenze Senza Fingerprint

Se la licenza viene emessa **senza** fingerprint:
- La validazione passa senza controllo ambiente
- Utile per licenze demo, trial, o cloud multi-tenant

### Best Practices Fingerprint

1. **Genera al primo avvio** e salva localmente
2. **Non rigenerare** ad ogni avvio (cambierebbe se cambia MAC/hostname)
3. **Comunica chiaramente** al cliente come ottenerlo
4. **Log tentativi falliti** per rilevare abusi

---

## Flussi Operativi

### 1. Emissione Diretta (Admin)

```
Admin GUI ──▶ POST /api/licenses/issue-license ──▶ Licenza Attiva
```

1. Admin compila il form di creazione licenza
2. Specifica cliente, entitlements, scadenza
3. Sistema genera `license_id` (es. `LIC-PA-2026-A1B2`)
4. Licenza salvata con stato `active`
5. Download file `.lic.json` firmato

### 2. Richiesta Attivazione (Self-Service)

```
Cliente ──▶ POST /activate-request ──▶ Pending
                                          │
Admin ──▶ POST /issue-license ◀───────────┘
              (con activation_request_id)
                    │
                    ▼
              Licenza Attiva
```

1. Cliente invia richiesta con dati e fingerprint
2. Sistema crea `ActivationRequest` con stato `pending`
3. Admin visualizza richieste in attesa
4. Admin approva ed emette licenza
5. Cliente riceve notifica/download

### 3. Validazione Runtime

```
App Cliente ──▶ POST /api/licenses/validate ──▶ { valid: true/false }
```

L'applicazione cliente verifica periodicamente:
- Stato licenza (active?)
- Scadenza (expires_at)
- Limiti utenti/istanze
- Moduli abilitati

### 4. Heartbeat (Monitoraggio)

```
App Cliente ──▶ POST /api/licenses/heartbeat ──▶ OK + days_remaining
```

Invio periodico (es. ogni ora) per:
- Tracciare istanze attive
- Monitorare utenti connessi
- Rilevare violazioni limiti

---

## API Endpoints

### Gestione Licenze

| Metodo | Endpoint | Descrizione |
|--------|----------|-------------|
| `POST` | `/api/licenses/issue-license` | Emette nuova licenza |
| `GET` | `/api/licenses/` | Lista tutte le licenze |
| `GET` | `/api/licenses/license/{id}` | Dettaglio licenza |
| `DELETE` | `/api/licenses/{id}` | Elimina licenza (admin) |
| `POST` | `/api/licenses/revoke` | Revoca licenza |

### Ciclo di Vita

| Metodo | Endpoint | Descrizione |
|--------|----------|-------------|
| `POST` | `/api/licenses/activate-request` | Richiedi attivazione |
| `GET` | `/api/licenses/activation-requests` | Lista richieste (admin) |
| `POST` | `/api/licenses/validate` | Valida licenza |
| `POST` | `/api/licenses/heartbeat` | Heartbeat |
| `POST` | `/api/licenses/refresh-license` | Rinnova validità |
| `POST` | `/api/licenses/deactivate` | Disattiva licenza |

---

## Esempi Pratici

### Esempio 1: Stessi limiti per tutte le app

```json
{
  "customer": {
    "name": "Studio Rossi SRL",
    "vat_or_cf": "12345678901"
  },
  "entitlements": {
    "modules": ["protocollo", "notifiche"],
    "max_users": 10,
    "max_instances": 1
  },
  "validity": {
    "expires_at": "2027-12-31"
  },
  "environment": {
    "deployment_type": "on_prem"
  }
}
```

### Esempio 2: Limiti diversi per ogni app

```json
{
  "customer": {
    "name": "Comune di Milano",
    "vat_or_cf": "00000000000"
  },
  "entitlements": {
    "modules": [],
    "max_users": 1,
    "max_instances": 1
  },
  "apps_entitlements": {
    "pramaia-helpdesk": {
      "enabled": true,
      "modules": ["tickets", "sla", "reports"],
      "users": {
        "admin": 5,
        "standard": 50,
        "viewer": 200
      },
      "max_instances": 3,
      "features": {
        "ai_assistant": true,
        "advanced_analytics": true
      }
    },
    "pramaia-inventory": {
      "enabled": true,
      "modules": ["beni", "ammortamenti"],
      "users": {
        "admin": 2,
        "standard": 20,
        "viewer": 50
      },
      "max_instances": 1
    }
  },
  "global_limits": {
    "max_total_users": 300,
    "max_concurrent_sessions": 100
  },
  "validity": {
    "expires_at": "2028-12-31",
    "maintenance_until": "2027-12-31"
  },
  "environment": {
    "deployment_type": "hybrid"
  }
}
```

### Esempio 3: Validazione per una singola app

```json
// POST /api/licenses/validate
{
  "license_id": "LIC-PA-2026-XXXX",
  "app_id": "pramaia-helpdesk",
  "role": "standard",
  "user_counts_by_role": {
    "admin": 4,
    "standard": 48,
    "viewer": 150
  },
  "check_instances": 2
}

// Response
{
  "valid": true,
  "status": "active",
  "message": "License valid for pramaia-helpdesk",
  "expires_at": "2028-12-31",
  "days_remaining": 1005,
  "details": {
    "users_remaining": {
      "admin": 1,
      "standard": 2,
      "viewer": 50
    },
    "instances_remaining": 1
  }
}
```

---

## 🔑 Firma Digitale

Ogni licenza è firmata digitalmente con RSA-SHA256:

1. Il payload `license` viene serializzato in JSON
2. Viene firmato con la chiave privata RSA
3. La firma è codificata in Base64
4. Il file include `key_fingerprint` per verificare la chiave

### Verifica Firma

L'applicazione cliente può verificare l'autenticità:

```python
import json
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

# Carica chiave pubblica (distribuita con l'app)
with open("public_key.pem", "rb") as f:
    public_key = serialization.load_pem_public_key(f.read())

# Verifica firma
license_data = json.dumps(lic_file["license"], separators=(',', ':'))
signature = base64.b64decode(lic_file["signature"])

public_key.verify(
    signature,
    license_data.encode(),
    padding.PKCS1v15(),
    hashes.SHA256()
)
```

---

## 📊 Best Practices

1. **Parti dagli stessi limiti per tutte le app** - Usa i limiti diversi solo se il contratto li prevede
2. **Imposta global_limits** - Previene abusi cross-app
3. **Abilita heartbeat** - Monitora utilizzo reale
4. **Usa maintenance_until** - Distingui validità da supporto
5. **Revoca vs Elimina** - Usa revoke per audit trail, delete solo per errori

---

## Changelog

| Data | Versione | Note |
|------|----------|------|
| 2026-03-28 | 1.0 | Documentazione iniziale |
| 2026-12-19 | 1.1 | Modalità rinominate; moduli divisi per app anche con gli stessi limiti |
