# Moon in Conflict

Plattformübergreifendes Echtzeitstrategiespiel (RTS) im **Clean Tactical Sci-Fi**-Stil mit strikter **90°-Top-Down-Draufsicht**, 200×150-Karten auf **Erde & Mond**, 3-Stufen-Ökonomie, 2-Stufen-Fog-of-War, On-Demand 3D-Orbit-Ansicht sowie **1vComputer (Lokal)** und **autoritativer 1v1-WebSocket-Multiplayer**.

---

## Schnellstart (Client + 1v1 WebSocket-Server)

```bash
npm install
npm run dev:full
```

`npm run dev:full` startet gleichzeitig:
- **Client (Vite):** `http://localhost:5173` (mit `--host` auch im lokalen WLAN erreichbar)
- **Autoritativer 1v1-Server (`ws`):** `ws://localhost:8080` (Health-Check: `http://localhost:8080/health`)

Weitere Skripte:
- `npm run dev` – nur lokaler Vite-Frontend-Server (`1vComputer`)
- `npm run dev:server` – nur der WebSocket-Server im Watch-Modus
- `npm run server` – startet den WebSocket-Server produktiv ohne Watch
- `npm run typecheck` – TypeScript-Prüfung (`tsc --noEmit`)
- `npm run build` – TypeScript-Check + produktiver Vite-Build

---

## 1v1 Online-Multiplayer testen

### Option A: Zwei Browserfenster auf demselben PC
1. Starte Client & Server mit `npm run dev:full`.
2. Öffne `http://localhost:5173` in **Fenster 1** (Host):
   - Klicke auf **1v1-Raum erstellen**.
   - Merke dir den angezeigten **5-stelligen Raum-Code** (oder klicke auf **Einladungslink**).
   - Wähle den **Erdkontinent** (*Europa*, *Nordamerika*, *Arktis* oder *Wüste*) und eine der **4 Teamfarben**.
3. Öffne `http://localhost:5173` in **Fenster 2** (Gast, oder öffne direkt den kopierten Einladungslink):
   - Gib den Raum-Code ein und klicke **Beitreten**.
   - Die vom Host gewählte Farbe ist automatisch als **Vergeben** gesperrt; wähle eine der übrigen 3 Farben.
4. Beide Spieler klicken **Bereit melden** → der synchronisierte Countdown startet (oder Host klickt **Sofort starten**).

### Option B: Zwei Geräte im selben WLAN (z. B. PC + Smartphone)
1. Starte `npm run dev:full` auf dem Host-PC. Im Terminal werden direkt die WLAN-Adressen ausgegeben, z. B.:
   - `WLAN: http://192.168.178.42:5173 | WS: ws://192.168.178.42:8080`
2. Öffne auf dem **PC** und auf dem **Smartphone** (im selben WLAN) `http://<LAN-IP>:5173`.
   - Die WebSocket-Adresse (`ws://<LAN-IP>:8080`) wird automatisch aus dem Browser-Hostnamen ermittelt (bei Bedarf unter *"WebSocket-Server-Adresse anpassen"* änderbar).
3. Erstelle auf Gerät 1 einen 1v1-Raum und tritt auf Gerät 2 mit dem Raum-Code bei.
4. **Hinweis für Windows-Firewall:** Falls das Smartphone keine Verbindung aufbauen kann, erlaube in der Windows-Firewall eingehende Verbindungen auf Port `5173` und `8080` für private Netzwerke.

---

## Disconnect- & Reconnect-Schutz (30 s Kulanzzeit)
- Bricht bei einem Spieler die Verbindung ab (z. B. App-Wechsel oder Netzwechsel am Smartphone), pausiert der Server das 1v1-Match für **30 Sekunden** mit sichtbarem Countdown.
- Kehrt der Spieler innerhalb der Kulanzzeit zurück (automatischer Reconnect oder über das Banner *"Wieder beitreten"* nach Tab-Reload mit gespeichertem Sitzungs-Token), wird der vollständige Spielstand nahtlos wiederhergestellt.
- Läuft die Kulanzzeit ab oder verlässt ein Spieler das Match aktiv über **Aufgeben**, gewinnt automatisch der verbleibende Spieler.

---

## Architektur-Überblick
- `src/config/` – Verbindliche JSON-Konfiguration (`units.json`, `buildings.json`, `map_economy.json`) & Themes (`themes.ts`).
- `src/simulation/` – Gemeinsame Simulations-Engine (`combat`, `economy`, `orbital`, `fogOfWar`, `buildings`, `units`, `harvester`, `transport`) – identisch genutzt vom lokalen `1vComputer`-Modus und dem autoritativen Server.
- `src/server/` – Autoritativer Node.js WebSocket-Server (`index.ts`, `roomManager.ts`, `matchRoom.ts`, `authoritativeSim.ts`, `snapshotBuilder.ts`) mit strikter serverseitiger Intent-Validierung und Fog-of-War-Snapshot-Filterung (RLE-komprimiert).
- `src/network/` – Gemeinsames Protokoll (`protocol.ts`), Reconnect-WebSocket-Client (`wsClient.ts`) und Remote-Session (`remoteSession.ts`).
- `src/ui/` & `src/render/` – 90°-Top-Down-Canvas-Renderer, On-Demand 3D-Orbit (`Three.js`), mobile-first HUD, Baumenü und Startmenü / 1v1-Lobby.
