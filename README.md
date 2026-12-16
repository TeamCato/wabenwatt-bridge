<img src="web/public/logo-512.png" width="128" height="128" alt="wabenwatt-bridge">

# wabenwatt-bridge

Reports the devices in your home network to [wabenwatt.de](https://wabenwatt.de): PV system, home battery and grid meter. A small Docker container with a web UI, no Home Assistant required.

## What it does

- **Sources:** evcc, Fronius (Solar API), Marstek local (Open API, UDP), Marstek via hm2mqtt, Zendure SolarFlow (zenSDK), APsystems EZ1 (local), OpenDTU, Deye/Solarman (logger web page), Shelly (Gen1–3, plug/PM/EM/3EM), Tasmota (plug, SML reading head), any HTTP JSON URL, any MQTT topic. Shelly, Zendure and Marstek are found on the home network automatically.
- **Devices:** Pair the bridge with wabenwatt.de: it shows a code, you confirm it on wabenwatt.de/bridge and the bridge fetches the tokens itself. With a persistent pairing it also picks up new devices and new tokens of that site every 10 minutes. Pasting the token of each device still works. The bridge checks every token with wabenwatt.de and suggests matching values. “Add a device” on the overview and the devices page walks through it step by step: device, source, mapping, trial run.
- **Checks:** battery sign (derived from the charge level), frozen values, stale sources, wrong plant type. Every warning says what to do.
- **Data-frugal:** no history on disk, only one hour in memory. It sends only what wabenwatt.de receives anyway.

The web UI is available in German and English.

## Run

```bash
mkdir wabenwatt-bridge && cd wabenwatt-bridge
curl -fsSLO https://raw.githubusercontent.com/TeamCato/wabenwatt-bridge/main/compose.yaml
docker compose up -d
```

Then open `http://<host>:8099`, set a password and follow the setup.

`network_mode: host` lets the bridge find devices on the home network by itself: Marstek by UDP broadcast, Shelly and Zendure by mDNS. Without host networking (Docker Desktop, some NAS) comment out `network_mode`, uncomment the `ports` lines below it and enter addresses by hand.

Runs on `linux/amd64` and `linux/arm64` (Raspberry Pi with a 64-bit OS).

### Update

The bridge checks GitHub once a day for a newer release (Settings, can be switched off) and shows how to update. It never updates itself, because that would need the Docker socket, which is root on the host.

```bash
docker compose pull && docker compose up -d
```

Settings and tokens live in the data volume and are kept.

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8099` | Port of the web UI |
| `WABENWATT_BRIDGE_DATA` | `/data` | Folder for `config.json` (holds the tokens, mode `0600`) |

## Security

The configuration holds your device tokens and, after a persistent pairing, the bridge key (it can list the devices of one site and fetch their report tokens, nothing else). The web UI is therefore protected by a local password. The diagnostics download leaves both out. To cut a bridge off, disconnect it on wabenwatt.de under Sites. Do not expose port 8099 to the internet.

## Develop

Node 24 or newer.

```bash
npm install
npm run dev        # API on :8099, data in ./data
npm run dev:web    # web UI with hot reload on :5180
npm test
npm run typecheck
```

A new driver is one file under `src/drivers/` plus an entry in `src/drivers/registry.ts`. Concept: [docs/68 in the Wabenwatt repo](https://github.com/TeamCato/wabenwatt.de/blob/main/docs/68-wabenwatt-bridge.md) (German).

UI texts live in `web/src/i18n/de.ts` and `en.ts`; every text needs both languages, otherwise the typecheck fails.

## Release

Bump `version` in `package.json` and push a tag `vX.Y.Z`. The action builds the image for `ghcr.io/teamcato/wabenwatt-bridge` and creates the GitHub release.

## License

MIT
