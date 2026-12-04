<img src="web/public/logo-512.png" width="128" height="128" alt="wabenwatt-bridge">

# wabenwatt-bridge

Meldet die Werte deiner Geräte im Heimnetz an [wabenwatt.de](https://wabenwatt.de): PV-Anlage, Hausspeicher und Netzzähler. Ein kleiner Docker-Container mit Weboberfläche, ohne Home Assistant.

*English below.*

## Was sie kann

- **Quellen:** evcc, Fronius (Solar API), Marstek lokal (Open API, UDP), Marstek über hm2mqtt, Zendure SolarFlow (zenSDK), APsystems EZ1 (lokal), OpenDTU, Deye/Solarman (Logger-Webseite), Shelly (Gen1–3, Plug/PM/EM/3EM), Tasmota (Steckdose, SML-Lesekopf), beliebige HTTP-JSON-URL, beliebiges MQTT-Topic. Shelly, Zendure und Marstek werden im Heimnetz automatisch gefunden.
- **Geräte:** Du fügst das Token jedes Wabenwatt-Geräts ein (Anlage, Hausspeicher, Zähler). Die Bridge prüft es bei wabenwatt.de und schlägt passende Werte vor.
- **Prüfung:** Vorzeichen beim Akku (aus dem Ladestand abgeleitet), eingefrorene Werte, veraltete Quellen, falscher Anlagentyp. Jede Warnung sagt, was zu tun ist.
- **Datensparsam:** Keine Historie auf der Platte, nur eine Stunde im Arbeitsspeicher. Gesendet wird nur, was wabenwatt.de ohnehin bekommt.

## Starten

```bash
mkdir wabenwatt-bridge && cd wabenwatt-bridge
curl -O https://raw.githubusercontent.com/TeamCato/wabenwatt-bridge/main/compose.yaml
docker compose up -d
```

Dann `http://<rechner>:8099` öffnen, Passwort festlegen und dem Assistenten folgen.

`network_mode: host` ist nötig, damit die Bridge Marstek-Speicher per Broadcast findet. Ohne Host-Netzwerk (Docker Desktop, manche NAS) die Zeile durch `ports: ["8099:8099"]` ersetzen und Adressen von Hand eingeben.

Läuft auf `linux/amd64` und `linux/arm64` (Raspberry Pi mit 64-Bit-OS).

### Einstellungen über Umgebungsvariablen

| Variable | Standard | Zweck |
|---|---|---|
| `PORT` | `8099` | Port der Oberfläche |
| `WABENWATT_BRIDGE_DATA` | `/data` | Ordner für `config.json` (enthält die Tokens, Rechte `0600`) |
| `WABENWATT_REPORT_URL` | `https://reports.wabenwatt.de/v1` | nur zum Testen |
| `WABENWATT_API_URL` | `https://api.wabenwatt.de` | nur zum Testen |

## Sicherheit

Die Konfiguration enthält deine Geräte-Tokens. Die Oberfläche ist deshalb mit einem lokalen Passwort geschützt. Mach Port 8099 nicht aus dem Internet erreichbar.

## Entwickeln

Node 24 oder neuer.

```bash
npm install
npm run dev        # API auf :8099, Daten in ./data
npm run dev:web    # Oberfläche mit Hot Reload auf :5180
npm test
npm run typecheck
```

Ein neuer Treiber ist eine Datei unter `src/drivers/` plus ein Eintrag in `src/drivers/registry.ts`. Konzept: [docs/68 im Wabenwatt-Repo](https://github.com/TeamCato/wabenwatt.de/blob/main/docs/68-wabenwatt-bridge.md).

Texte der Oberfläche stehen in `web/src/i18n/de.ts` und `en.ts`; jeder Text braucht beide Sprachen, sonst bricht der Typecheck.

## Release

`version` in `package.json` erhöhen, Tag `vX.Y.Z` pushen. Die Action baut das Image für `ghcr.io/teamcato/wabenwatt-bridge` und legt das GitHub-Release an.

---

## English

wabenwatt-bridge reports your home devices (PV, home battery, grid meter) to wabenwatt.de. It is a small Docker container with a web UI, no Home Assistant required. Start it with the `compose.yaml` above, open `http://<host>:8099`, set a password and follow the setup. Sources: evcc, Fronius (Solar API), Marstek local API, Marstek via hm2mqtt, Zendure SolarFlow (zenSDK), APsystems EZ1 (local), OpenDTU, Deye/Solarman (logger web page), Shelly (Gen1–3, plug/PM/EM/3EM), Tasmota (plug, SML reading head), any HTTP JSON URL, any MQTT topic.

## Lizenz / License

MIT
