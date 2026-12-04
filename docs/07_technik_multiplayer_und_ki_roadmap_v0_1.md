# Moon in Conflict – 07: Technik-Architektur, Multiplayer & KI-Roadmap (V0_1)

> **Dokumenten-Status:** Abgeglichene Fassung `V0_1` + **Patch 6 (Version 3.6)** (Gruppengeschwindigkeit im Verband, `2×`-Punktesystem im Snapshot, persistente Best-of-5-Online-Bestenliste via `GET /leaderboard` & `SERVER_STATUS`, **Superwaffe** `base_artillery` ab HQ Stufe 3 inkl. `FIRE_BASE_ARTILLERY`-Intent, globalem 30-Sekunden-Countdown & `80 %`-HQ-Schadensdeckel, einklappbare Minimap & absolutes HQ-Sieg-/Ausscheidenskriterium mit `defeatedOwners`)

---

## 1. Festgelegter Tech-Stack (Browsergame / Web-App)

Da das Spiel auf **Android, iOS und PC** ohne App-Store-Hürden laufen und von einem KI-Coding-Agenten (**Gemini 4 Neon**) ohne eigene Programmierkenntnisse erstellt werden soll, ist ein reiner **TypeScript/HTML5-Web-Stack** die praktikabelste Wahl:

| Schicht | Technologie | Begründung |
| :--- | :--- | :--- |
| **2D-Schlachtfeld & UI** | **HTML5 Canvas** (+ Tailwind CSS / HTML-HUD) | Maximale Performance für `$90^\circ$`-Top-Down-Vektor-/Canvas-Grafiken; direkter Code-Zugriff für KI-Agenten; bereits durch die Exposés erprobt. |
| **3D-Orbit-Ansicht** *(Mond-Ausbaustufe)* | **Three.js** | Leichtgewichtig für drehbare 3D-Globen (Erde & Mond) mit taktischen Markern; erst erforderlich, sobald der Mond-Schauplatz aktiviert wird. |
| **Programmiersprache** | **TypeScript** | Typensicherheit reduziert KI-Folgefehler bei komplexen Spielzuständen (Einheiten, Gebäude, Zonen, Pakete). |
| **Multiplayer-Backend** | **WebSockets** mit autoritativem Server (**Colyseus** oder **PartyKit**) | Verhindert Desyncs zwischen Smartphone & PC und umgeht Mobilfunk-NAT-Probleme von WebRTC/Peer-to-Peer. |
| **Entwicklungsumgebung (IDE)** | **Google Antigravity** *(Empfehlung)* oder **Cursor** | Native Unterstützung für **Gemini 4 Neon** (in Antigravity ideal im *Orchestrator-Modus* mit integriertem Browser-Test). |

---

## 2. Simulations-Engine, Multiplayer-Architektur & `1vComputer`-Bot

### 2.1 Autoritativer Server & Gemeinsame Simulations-Engine
* Die gesamte Spiellogik (`shared/simulation/`) wird sauber vom Netzwerk getrennt geschrieben. Dadurch nutzt der **lokale `1vComputer`-Modus** exakt dieselbe Simulations-Engine im Browser wie der **autoritative WebSocket-Server im `1v1`-Online-Modus**.
* **Datenmodell-Grundregeln:**
  * Globales `metal` pro Spieler; separates `energyNet` pro Planet (`earth`, `moon`).
  * **AABB-Zonen-, Radar-Limit- & Mauer-L-BFS-Validator (V1.2B):** Prüft bei jedem `BUILD`- und `BUILD_WALL_CHAIN`-Intent gegen alle aktiven HQ-/Mond-Außenposten- (`$41 \times 41$`), Radar-Außenposten- (`$12 \times 12$`, max. `10` Türme & `2` Raffinerien je Außenposten, max. `3` Erd-Radare pro Spieler) und Sperrzonen (`$20 \times 20$`), dass keine Überschneidung vorliegt (`allowEdgeAdjacency: true`), außerhalb der HQ-Zone eine eigene Einheit im `$12$`-Felder-Radius steht und geplante Mauerlinien/L-Winkel per kombinierter 4-Wege-BFS mindestens `$1$` freies Durchgangsfeld für HQ/Mond-Außenposten/Radar lassen.
  * **Autonome Erzsammler-State-Machine & FoW-bewusstes A* (V1.2A/B):** Jede `metal_refinery` steuert ihren Sammler über klare Zustände (`SEEK_ORE -> MOVE_TO_ORE -> WAIT_FOR_SLOT -> HARVEST -> RETURN_TO_REFINERY -> UNLOAD`) mit max. `$1$` aktivem und `$2$` wartenden Sammlern je Erzquelle (max. `$3$` zugewiesen), automatischer Umleitung ab dem `4.` Sammler bzw. Warten an der Raffinerie sowie `autoRespawnEnabled` (`metal >= 100`). Bodeneinheiten nutzen FoW-bewusstes A*-Pathfinding mit automatischem Rerouting bei neu aufgedeckten Hindernissen.
  * **Aktive Truppen-Verteidigung, Mauer-Schussumleitung & Turm-Energiespitzen (V1.2B):** Steuerbare Einheiten verfolgen Angreifer innerhalb von `$10$` Feldern um ihren Ankerpunkt; Bodenfeuer durch feindliche Mauern wird per Segment-AABB-Test auf das Mauersegment umgeleitet; feuernde Türme addieren `$+5$` Energieverbrauch auf das lokale Planetennetz (bei Bilanz `< 0` sofort **`25 %`** Feuerrate).
  * **Mond-Außenposten-Limit, Auto-$^3\text{He}$-Shuttle & Server-Fog-of-War (V1.2B):** Maximal `1` `moon_outpost` pro Spieler gleichzeitig; Orbital-Transporter unterstützen den autoritativen `TOGGLE_AUTO_HE3`-Pendelmodus (Mond `>= 50 %` ³He ↔ Erde). Der Server berechnet pro Spieler eine 3-Stufen-Sichtbarkeitsmaske (`Uint8Array(30000)` mit vorberechneten Sichtkreis-Offsets & Dirty-Flag-Caching), überträgt nur aufgeklärte gegnerische Objekte sowie RLE-komprimierten Fog-of-War und deckt nach Verlust des Erd-HQs den gegnerischen `moon_outpost` auf.
  * **Befehlssatz (bis Patch 5 / V3.5):** `MOVE` *(inkl. einheitlicher Verbandsgeschwindigkeit)*, `ATTACK`, `BUILD`, `BUILD_WALL_CHAIN`, `SELL_BUILDING`, `TOGGLE_REPAIR_BUILDING`, `UPGRADE_BUILDING`, `BUY_BUILDING_EXTENSION`, `ACTIVATE_REACTOR_OVERCLOCK`, `SWITCH_TURRET_MODE`, `SWITCH_BUILDING_WEAPON_MODE`, `SWITCH_UNIT_WEAPON_MODE`, `TOGGLE_STEALTH`, `BUY_TECH_UPGRADE`, `PRODUCE`, `CANCEL_PRODUCTION`, `TOGGLE_RESPAWN`, `SET_RALLY_POINT`, `BOARD_TRANSPORT`, `LOAD_TRANSPORT`, `UNLOAD_TRANSPORT`, `LOAD_MOON_HQ_KIT`, `LOAD_METAL_ORBITAL`, `UNLOAD_METAL_ORBITAL`, `DEPLOY_MOON_HQ`, `LAUNCH_ORBITAL`, `TOGGLE_AUTO_HE3`, `SEND_HE3`, `SEND_TEAM_SUPPLY` und **`FIRE_BASE_ARTILLERY`**.
  * **Punktesystem & Best-of-5-Persistenz (Patch 5 / V3.5):** `MatchStats.scores` zählt ganzzahlig (`+1` Mauer, `+2` Einheit, `+4` Gebäude) und wird als `playerScore` / `ownerScores` im autoritativen Snapshot übertragen. `LeaderboardStore` (`src/server/leaderboard.ts`) speichert ausschließlich regulär abgeschlossene Online-Matches (menschliche Spieler, strikt `{ name, score }` mit `<= 16` Zeichen ohne IPs/Zeitstempel) dauerhaft als JSON und liefert sie über `GET /leaderboard` sowie `SERVER_STATUS`.
  * **Superwaffe ab HQ Stufe 3 & absolutes HQ-Siegkriterium (Patch 6 / V3.6):** `base_artillery` (UI-Name **„Superwaffe“**) verlangt autoritativ und im Client-UI `requiresHqLevel: 3`. Die Sieg- und Ausscheidenslogik (`matchState.ts`, `sessionStep.ts`, `matchRoom.ts`) prüft ausschließlich intakte HQs (`hq`, `moon_outpost`) ohne Abhängigkeit von Produktionsgebäuden: Verliert ein Spieler sein letztes HQ, gilt er sofort als besiegt (`defeatedOwners` im Snapshot, Befehle serverseitig abgelehnt, verbleibende Objekte im Team-Match bereinigt); sobald ein Team kein HQ mehr besitzt und das andere noch mindestens ein HQ hält, endet das Match sofort.

### 2.2 Einheitliche 4-Slot-Lobby & Raum-Beitritt (Lokal & Online – V2.1)
* **Einheitliche 4-Slot-Lobby:** Beim Erstellen eines Spiels (lokal wie online) öffnet sich immer eine 4-Slot-Lobby (`Team Links`: 2 Slots, `Team Rechts`: 2 Slots). Jeder Slot ist auf **Spieler**, **Bot (`Leicht` / `Mittel` / `Schwer`)** oder **Leer** konfigurierbar (`CONFIGURE_SLOT`, `SELECT_SLOT`, `SELECT_TEAM`, `SELECT_COLOR`, `SELECT_CONTINENT`).
* **Start ab 2 besetzten Slots:** Sobald mindestens `2` Slots besetzt sind (mind. 1 pro Team) und alle menschlichen Spieler bereit sind, startet das Match (`1v1`, `1v2`, `2v1`, `2v2`, `1vBot`, `1v2-Bots`, `2vBot`). `UNLOAD_METAL_ORBITAL` erlaubt das Zurückbuchen geladener `500 Fe` auf `feEarth` solange der Orbital-Transporter auf der Erde gelandet ist.
* **Geteilte Team-Sicht & Perspektiv-Snapshots:** Team Links (`player`, `ally`) und Team Rechts (`opponent`, `opponent2`) teilen jeweils eine `FogOfWarState`-Instanz (`Uint8Array(30000)`) pro Planet. Der Server bildet jeden Snapshot perspektivisch auf den Empfänger (`player` / `ally` / `opponent` / `opponent2`) ab und überträgt `activeSlots` sowie individuelle Farben (`ownerColors`).

### 2.3 Architektur der Mehrslot-Bot-KI mit 3 Schwierigkeitsgraden (V2.1)
* `SkirmishBotAI` (`botAi.ts`, `botCombatAndWaves.ts`, `botMoonAndCounters.ts`) unterstützt bis zu **`3` Bots gleichzeitig** in beliebigen Slots (lokal wie auf dem autoritativen Server) mit 3 Schwierigkeitsgraden:
  * **Leicht (`~2,8 s` Takt):** Kleine Angriffswellen (`3–4` Einheiten), einfache Truppenmischung ohne Konter-Logik, keine Außenposten- oder Mond-Expansion.
  * **Mittel (`~1,5 s` Takt):** Gemischte Boden-/Lufttruppen, Radar-Außenposten an Mittelquellen, mittlere Wellen (`5–7` Einheiten) und grundlegende Mond-Besiedlung.
  * **Schwer (`~0,8 s` Takt):** Aktive **Schere-Stein-Papier-Konterproduktion** (FoW-konform anhand sichtbarer gegnerischer Einheiten), zügige 2. Raffinerie, Mond-`³He`-Fusionsboost mit `Auto-³He-Transport`, koordinierte `8–10`-Einheiten-Wellen und aktive Basis-/Verbündeten-Verteidigung.

### 2.4 Technische Umsetzung der Disconnect-Regel (`30 s` Kulanzzeit – V2B)
* Verliert ein WebSocket-Client die Verbindung, setzt der Server den Raumstatus für maximal **`$30\text{ s}$`** (`DISCONNECT_GRACE_SEC`) auf pausiert (mit sichtbarem Countdown).
* **Reconnect innerhalb von `$30\text{ s}$`:** Client erhält kompletten Zustands-Snapshot und spielt nahtlos weiter.
* **Nach `$30\text{ s}$` im `1v1`:** Server beendet das Match sofort mit Sieg für den verbundenen Gegner.
* **Nach `$30\text{ s}$` im `2v2` (V2B):** Alle Einheiten, Gebäude, Bauzonen, Orbital-Missionen und Ressourcen des getrennten Spielers werden automatisch (`originalOwner`-Tracking in `teamDelegation.ts`) an seinen verbundenen Teamkollegen übergeben, sodass das Match weiterläuft; beim späteren Reconnect werden Einheiten, Gebäude und ein fairer Ressourcenanteil nahtlos zurückübertragen. Fällt ein ganzes Team aus, gewinnt das andere Team.

---

## 3. Performance- & Mobile-Pflichtanforderungen (`$200 \times 150$` Karte)

1. **Hochleistungs-A* mit Min-Heap & TypedArrays:** Binärer Min-Heap + flache `Int32Array` / `Float32Array`-Puffer (keine JS-Objekte pro Feld), um Garbage-Collection-Ruckler auf Smartphones bei `$30.000$` Feldern zu verhindern.
2. **Gruppen-Pathfinding & Frame-Budget:** Bei gleichzeitigen Gruppenbefehlen (Doppeltipp) werden Pfadberechnungen auf maximal **`2–3` Einheiten pro Frame** verteilt (`60 FPS` bleiben stabil).
3. **Effizienter 2-Stufen-Fog-of-War:** Speicherung als kompaktes **`Uint8Array(30000)`** (`0` = abgedunkelt, `1` = aktiv sichtbar), das nur alle **`$150\text{–}200\text{ ms}$`** aktualisiert und per kleinem Offscreen-Canvas weich skaliert über das Viewport gelegt wird (minimaler GPU-/CPU-Aufwand auf Handys).
4. **Viewport-Culling:** Das 2D-Canvas zeichnet ausschließlich Rasterfelder, Gebäude, Berge, Erzquellen und Einheiten innerhalb des aktuell sichtbaren Kamera-Ausschnitts.
5. **On-Demand 3D-Rendering (sobald Mond/Orbit aktiv):** `Three.js` rendert nur bei geöffneter 3D-Orbit-Ansicht.
6. **DPR-Begrenzung:** `window.devicePixelRatio` wird auf maximal `2` gedeckelt.

---

## 4. Empfohlene Projektstruktur & Hosting für Freunde

### 4.1 Lokaler Projektordner für Gemini 4 Neon
```text
moon-in-conflict/
├── docs/
│   ├── 01_Spielkonzept_und_Rahmenbedingungen_V0_1.md
│   ├── 02_Truppenauflistung_und_Werte_V0_1.md
│   ├── 03_Gebaeudeauflistung_und_Details_V0_1.md
│   ├── 04_Bedienung_und_Steuerung_V0_1.md
│   ├── 05_Grafisches_Design_und_Darstellung_V0_1.md
│   ├── 06_Karten_Terrain_und_Oekonomie_V0_1.md
│   ├── 07_Technik_Multiplayer_und_Roadmap_V0_1.md
│   └── reference_html/ (Grafisches Exposé & Kampfgebiete-/Steuerungs-Prototypen)
├── shared/ (Gemeinsame Simulations-Engine, JSON-Konfig, A*-Pathfinding, Zonen-Validator, Fog-of-War & Bot)
├── client/ (Frontend: HTML5 Canvas, Touch-UI, optional Three.js)
└── server/ (Multiplayer-Backend: Colyseus oder PartyKit für 1v1)
```

### 4.2 Kostenfreies / günstiges Hosting für Spieltests
* **Frontend (Browserspiel):** Über GitHub an **Vercel**, **Netlify** oder **Cloudflare Pages** anbinden (sofort per HTTPS-Link auf iOS, Android & PC spielbar).
* **Multiplayer-Server:** **PartyKit** (Cloudflare-Infrastruktur) oder **Render** / **Fly.io** (für Colyseus/Node.js).

---

## 5. Modularer 4-Meilenstein-Bauplan (Earth-V1 zuerst, Mond als saubere Erweiterung)

Durch die klare Trennung von Erde und Mond ist das Spiel bereits nach **Meilenstein 1, 2 & 3A** eine **vollständige, runde Version 1**, mit der du direkt online mit Freunden spielen kannst – der Mond-Schauplatz lässt sich ohne Umbau bestehender Systeme anschließend als **V1.5 / V2** ergänzen:

1. **Meilenstein 1 – Spielbarer Kern & `1vComputer` (Erde):**
   * Einlesen der JSON-Konfiguration (`02`, `03`, `06`), `$200 \times 150$` punktsymmetrische Erdkarte (*Europa*) mit Bergen, 3 Korridoren, 3-Stufen-Erzquellen (`$2 \times 2$`), `$41 \times 41$` HQ-Zone, `$12 \times 12$` Radar-Außenposten, `$20 \times 20$` Zentrums-Sperrzone (AABB-Nicht-Überschneidung), 2-Stufen-Fog-of-War, Minimap, kompletter Touch-/Maus-Steuerung (`04`), Gebäude-Abriss (`50 %`), autonomem Erzsammler (inkl. `Auto-Respawn`-Toggle), Kerngebäuden, ersten Kampfeinheiten sowie dem **einfachen `1vComputer`-Skript-Bot**.
2. **Meilenstein 2 – Alle Erd-Inhalte & `1v1` Online-Multiplayer:**
   * Vervollständigung aller **8 Erd-Kampfeinheiten** (inkl. Buggy-Infanterietransport, Dropship, VTOL-Schwebe, Zielpriorität) und **9 Erd-Gebäude**, Anbindung des autoritativen WebSocket-Servers (Colyseus/PartyKit), Raum-Code-Lobby (`1v1`), exklusive 4-Farben-Wahl, Server-Fog-of-War und 2-Minuten-Disconnect-Regel.
3. **Meilenstein 3 – Mobile-Feinschliff & Online-Release von `V1` (Earth-Edition):**
   * Praxistest auf echten Android- und iOS-Smartphones (Touch-Hitboxen, `$30.000$`-Feld-A*- & Fog-of-War-Performance, Tageslicht-Kontrast), Balancing-Feinschliff und Deployment auf Vercel/Cloudflare + PartyKit/Render für `1v1`-Matches mit Freunden.
4. **Meilenstein 4 (`V1.5` / `V2` Erweiterung) – Mond-Schauplatz, $^3\text{He}$, 3D-Orbit & `2v2`:**
   * Aktivierung der `$200 \times 150$` Mondkarte mit eigenem Stromnetz, Raumhafen, Orbital-Transporter, Mond-HQ-Bausatz, $^3\text{He}$-Extraktor/Katapult, Fusionsreaktor-Boost, Planeten-Umschalter mit Alert-System, On-Demand `Three.js` 3D-Orbit-Ansicht sowie Freischaltung des vorbereiteten **`2v2`-Team-Modus** (Team Links vs. Team Rechts).