# Moon in Conflict – 06: Kartenstruktur, Terrain-Generierung & Ökonomie (V0_1)

> **Dokumenten-Status:** Abgeglichene Fassung `V0_1` + **Version 2.1** (Kartengröße `$200 \times 150$`, Erd-HQ `$5 \times 5$` mit `$41 \times 41$` Zone, `$12 \times 12$` Radar-Außenposten auf Erde [max. 3] & Mond [max. 1], `$20 \times 20$` Zentrums-Sperrzone, dynamische 2–4-Slot-Karten mit HQs/Starter-Adern nur für besetzte Slots, Ressource **`Fe`** & Energie in **`MW`**, Energiemangel `-50 %` Abbau/Förderung/Rekrutierung/Türme & `-25 %` Bau)

---

## 1. Kartenstruktur, Dimensionen & HQ-Startpositionen

* **Karten-Setup:** Pro Match existiert auf der **Erde** eine große, zusammenhängende 2D-Karte ohne Ladezeiten (in der Mond-Ausbaustufe ergänzt durch eine gleich große, zusammenhängende 2D-Mondkarte).
* **Verbindliche Kartengröße:** **`$200 \times 150$` Felder** (`$30.000$` Rasterfelder pro Himmelskörper; 0-basierte Koordinaten `$x \in [0, 199]$`, `$y \in [0, 149]$`, `$y = 0$` oben; bei `$44\text{ px/Feld}$` entspricht dies `$8.800 \times 6.600\text{ px}$`).
* **Standard-HQ-Positionierung (`$30$` Felder Randabstand):**
  * Jedes Start-HQ (`$3 \times 3$`) wird mit seinem Mittelpunkt exakt **`$30$` Felder** von den beiden nächstgelegenen Kartenkanten entfernt platziert (`$10$` freie Pufferfelder hinter dem `$41 \times 41$`-Bauquadrat).
  * **`1v1` & `1vComputer` (V1):**
    * **Spieler 1 (Team Links):** Links unten bei `(30, 119)` *(Bauzone `x ∈ [10, 50]`, `y ∈ [99, 139]`)*
    * **Spieler 2 / Computer (Team Rechts):** Rechts oben bei `(169, 30)` *(Bauzone `x ∈ [149, 189]`, `y ∈ [10, 50]`)*
  * **`2v2` (`V2+` – Team Links gegen Team Rechts):**
    * **Team Links:** Links unten `(30, 119)` und Links oben `(30, 30)`
    * **Team Rechts:** Rechts oben `(169, 30)` und Rechts unten `(169, 119)`
* **Kontinent-Auswahl durch den Host:** Der Sitzungshost wählt vor dem Start den Erdkontinent (V1: **Europa**).

---

## 2. Bauzonen, Zentrums-Sperrzone & strikte Nicht-Überschneidungsregel

Alle Bau- und Sperrzonen sind als **achsenparallele Raster-Quadrate (AABB)** definiert:

| Zonen-Typ | Auslöser | Größe (Felder) | Randabstand | Erlaubte Gebäude |
| :--- | :--- | :---: | :---: | :--- |
| **HQ- / Mond-Außenposten-Bauzone** | Erd-HQ (`$3 \times 3$`) bzw. Mond-Außenposten (`moon_outpost`, max. `1`/Spieler) | **`$41 \times 41$`** | `$19$` Felder in alle 4 Richtungen | Alle freigeschalteten Gebäude *(kein 2. Erd-HQ; max. 1 Mond-Außenposten)* |
| **Radar-Außenposten-Zone** *(nur Erde)* | Radar-Station (`$2 \times 2$`) außerhalb HQ-Zone *(eigene Einheit `$\le 12$` Felder; max. `3` Erd-Radare/Spieler)* | **`$12 \times 12$`** | `$5$` Felder in alle 4 Richtungen (`$140$` freie Felder) | **`metal_refinery` (max. `2`), `wall`, `turret_ground` & `turret_aa` (zus. max. `10`)** |
| **Zentrums-Sperrzone** *(nur Erde)* | Feste Karte-Mitte rund um `$2 \times 2$` Zentrumsquelle `x ∈ [99, 100]`, `y ∈ [74, 75]` | **`$20 \times 20$`** *(`x ∈ [90, 109]`, `y ∈ [65, 84]`)* | `$9$` Felder in alle 4 Richtungen | **Keine** (absolutes Bauverbot) |

### 2.1 Verbindliche Nicht-Überschneidungsregel (Kante an Kante)
1. **Keine Überlappung (`allowZoneOverlap: false`):** Bauzonen und Sperrzonen (sowohl HQ-Zonen, eigene/feindliche Radar-Außenposten als auch die `$20 \times 20$` Zentrums-Sperrzone) dürfen sich um **kein einziges Rasterfeld** überschneiden.
2. **Bündiges Aneinanderliegen (`allowEdgeAdjacency: true`):** Zonen dürfen exakt **Kante an Kante** aneinander liegen (z. B. `A.maxX === B.minX - 1`).
3. **Ausnahme Hauptbasis:** Eine Radar-Station **innerhalb** der eigenen `$41 \times 41$` HQ-Bauzone erzeugt **keine** zusätzliche Außenposten-Bauzone.
4. **AABB-Prüfformel:** Zwei Zonen `$A$` und `$B$` (inklusive Rastergrenzen `[minX, maxX]`, `[minY, maxY]`) überschneiden sich genau dann nicht, wenn gilt: `A.maxX < B.minX || A.minX > B.maxX || A.maxY < B.minY || A.minY > B.maxY`.

### 2.2 Exakter Sichtweiten-Nachweis an der Kartenmitte (Radar `$18$` Felder)
Liegt eine `$12 \times 12$` Radar-Außenposten-Zone bündig westlich an der `$20 \times 20$` Zentrums-Sperrzone (`x ∈ [90, 109]`), belegt sie `x ∈ [78, 89]`:
* Die `$2 \times 2$` **Radar-Station** steht zentriert auf `x ∈ [83, 84]`, `y ∈ [74, 75]` (geometrischer Mittelpunkt `(84,0; 75,0)`).
* Mit ihrer **`$18$`-Felder-Sichtweite** deckt sie nach Osten bis exakt `x = 102,0` auf:
  * **Zentrumsquelle (`x ∈ [99, 100]`):** Feld `99` (`$15,5$` Felder) und Feld `100` (`$16,5$` Felder) sind **vollständig aufgedeckt**.
  * **Genau `$1$` weiteres Feld dahinter (`x = 101`):** Mittelpunkt `(101,5; 74,5)` liegt exakt **`$17,51 \le 18,0$` Felder** entfernt und wird **ebenfalls selbst vom Radar aufgedeckt** (`x = 102` bei `$18,51$` Feldern liegt außerhalb).
* Die `$2 \times 2$` **Metall-Raffinerie** ganz vorn an der Außenposten-Kante (`x ∈ [88, 89]`) hat einen sauberen Sammler-Fahrweg von **`$d = 10$` Feldern** bis zur Zentrumsquelle.

---

## 3. Terrain-Generierung, Symmetrie & Geteilte Team-Sicht (V2B)

* **`1v1` / `1vComputer` – Strikte `$180^\circ$`-Punktsymmetrie:** Alle Bergketten, Stufe-1-Startquellen und Stufe-2-Mittelquellen werden exakt punktsymmetrisch zum Kartenmittelpunkt `(100,0; 75,0)` gespiegelt (`x' = 199 - x`, `y' = 149 - y`).
* **`2v2` (V2B) – Strikte 4-Quadranten-Symmetrie (Erde & Mond):**
  * Alle 4 Start-HQs (`Team Links`: `(30, 119)` & `(30, 30)`; `Team Rechts`: `(169, 30)` & `(169, 119)`), Außenquellen und Hindernisse werden exakt an X- und Y-Achse in alle 4 Quadranten gespiegelt.
  * Jeder der 4 Spieler erhält genau **1 nahe Quelle** im `$40$`-Felder-Radius um sein HQ (`30,0` Felder Abstand auf der Erde) sowie **1 mittelnahe Quadrantenquelle** mit **identischem Ertrag** (`180` Metall / `4 s` auf der Erde; `2×2` `³He`-Adern auf dem Mond) bei identischem Laufweg-Balancing.
  * Die **Zentrumsquelle** (`400` Metall / `10 s` inkl. `$20 \times 20$`-Sperrzone auf der Erde bzw. zentrale `³He`-Ader auf dem Mond) bleibt als einzige hochergiebige Quelle in der Mitte umkämpft.
  * **Berge & Kraterwälle (`2v2`):** Ein `25` Felder breiter, bergfreier Verbündeten-Korridor verbindet die beiden HQs jeder Teamseite direkt miteinander; alle 8 Außenquellen bleiben frei erreichbar und `4` breite Durchgänge führen zur umkämpften Kartenmitte.
* **2-Stufen-Fog-of-War & geteilte Team-Sicht (`2v2`):**
  * Terrain, Berge, Erzquellen und Sperrzonen bleiben nach Erkundung abgedunkelt lesbar; Gegner sind nur in aktiver Sicht sichtbar.
  * Im **`2v2`** teilen verbündete Spieler desselben Teams ihr gesamtes `fogState` auf Erde und Mond in Echtzeit und sehen alle Einheiten, Gebäude und Aufklärungsdaten ihres Teamkollegen.

---

## 4. Das 3-Ressourcen-System, 3-Stufen-Erzabbau & Wirtschaft

### 4.1 Übersicht der 3 Ressourcen & Netze

| Ressource | Geltungsbereich | Gewinnung | Verwendung | Besonderheit |
| :--- | :---: | :--- | :--- | :--- |
| **1. Metall** | **Global** *(Erde & Mond gemeinsam)* | Passiv über HQ (`$+5/\text{s}$`) + **Metall-Raffinerien mit autonomen Erzsammlern** (nur Erde) | Bau aller Gebäude, Einheiten & Sammler-Respawns | Startbestand: **`$1.000$` Metall**. |
| **2. Energie** | **Getrennt pro Planet** *(Erd-Netz vs. Mond-Netz)* | HQ / Mond-Außenposten (`$+30$`), **Kraftwerke/Reaktoren** (`$+50$`), **Fusionsreaktor** (`$+120$` aktiv, nur Erde) | Versorgt Produktionsgebäude, Radar, Raumhafen & Türme des jeweiligen Planeten (**`+5` Energie-Feuerspitze pro aktiv feuerndem Turm**) | **Lokale Low-Power-Strafe (`< 0`, V1.2B):** Auf dem betroffenen Planeten sinken Bau-, Produktions- & Sammler-Respawn-Geschwindigkeit um `$-50\ \%$` (`0,5×`), und die **Turm-Feuerrate sinkt auf `25 %` (`0,25×`)**; Radar-Aufklärung schaltet ab (`$12 \times 12$`-Bauzone bleibt bestehen). |
| **3. Helium-3 ($^3\text{He}$)** *(Mond-Ausbaustufe)* | Mond-Abbau $\rightarrow$ Erd-Verbrauch | Exklusiv auf dem **Mond** über **$^3\text{He}$-Extraktoren** (`$+2,0/\text{s}$`) | Rücktransport zur Erde und Verbrauch im **Fusionsreaktor** (`$-1,5/\text{s}$`) | Startbestand: **`$0$`**. Aktiviert den Erd-Fusionsboost. |

### 4.2 Das 3-Stufen-Erzquellensystem & autonome Erzsammler (Erde)
Alle Metall-Erzquellen auf der Erde sind **`$2 \times 2$` Rasterfelder** groß (unbebaubar, von allen angrenzenden Kacheln anfahrbar) und **unendlich ergiebig**.

* **Autonomer Erzsammler:** Jede Metall-Raffinerie besitzt genau **1 eigenen Erzsammler** (`$400$` HP, `Leicht-Gepanzert`, `$2,5\text{ Felder/s}$`, **`$6$` Felder Sichtweite**, Entladezeit `$1\text{ s}$`). Er sucht automatisch die nächste gültige Erzquelle im **`$35$`-Felder-Radius**.
* **Warteschlange & 3er-Obergrenze pro Erzquelle (Patch 1B):** Maximal **`$1$` aktiver Sammler** baut gleichzeitig an einer Erzquelle ab; bis zu **`$2$` weitere Sammler** reihen sich geordnet in der FIFO-Warteschlange (`WAIT_FOR_SLOT`) vor der Quelle ein (**max. `$3$` zugewiesene Sammler pro Quelle**). Ein **4. Sammler** wird automatisch zur nächstgelegenen anderen gültigen Quelle (`< 3` Sammler) umgeleitet oder wartet an der Raffinerie, falls alle erreichbaren Quellen voll sind. Die Raffinerie-Vorschau zeigt die Belegung als `0/3` bis `3/3`.
* **Zerstörung & Respawn:** Wird der Sammler zerstört, baut seine Raffinerie ihn in **`$12\text{ s}$`** (`$24\text{ s}$` bei Energiemangel) für **`$100$` Metall** automatisch neu. Bei `< 100` Metall pausiert der Timer ohne Negativkonto; per Button **`Auto-Respawn: AN / AUS`** lässt sich der Neubau jederzeit stoppen.

| Quellen-Stufe | Lage & Symmetrie | Sperrzone | Metall / Ladung (`$L$`, V1.2B) | Abbauzeit (`$t_{\text{Abbau}}$`) | Einkommen ab Hauptbasis | Einkommen ab Radar-Außenposten | Amortisation Außenposten (`$650$` Metall) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Stufe 1: Startquelle** *(je 1 pro Spieler)* | Punktsymmetrisch **`$28\text{–}32$` Felder** vom HQ (`$8\text{–}12$` Felder außerhalb `$41 \times 41$`, garantiert im `$40$`-Radius) | Keine | **`$120$` Metall** | `$4\text{ s}$` | **`$9,2\text{ Metall/s}$`** *(`$d = 10$`)* | — *(nicht nötig)* | — |
| **Stufe 2: Mittelquelle** *(je 1 pro Spieler)* | Punktsymmetrisch zwischen Startquelle & Kartenmitte | Keine | **`$170$` Metall** | `$6\text{ s}$` | **`$5,5\text{ Metall/s}$`** *(`$d = 30$`)* | **`$14,4\text{ Metall/s}$`** *(`$d = 6$`)* | **`$45,1\text{ s}$`** *(inkl. Reaktor `$57,6\text{ s}$`)* |
| **Stufe 3: Zentrumsquelle** *(1× umkämpft)* | Exakte Kartenmitte `x ∈ [99, 100]`, `y ∈ [74, 75]` | **`$20 \times 20$` Felder** *(`$9$` Rand)* | **`$400$` Metall** | `$10\text{ s}$` | *außerhalb `$35$`-Suchradius* | **`$21,1\text{ Metall/s}$`** *(`$d = 10$`)* | **`$30,8\text{ s}$`** *(inkl. Reaktor `$39,3\text{ s}$`)* |

*(Rechenweg Stufe 3 bei `$d = 10$`: `$\text{Zyklus} = \frac{2 \cdot 10}{2,5} + 10 + 1 = 19,0\text{ s}$` $\rightarrow$ `$\frac{400}{19,0} = \mathbf{21,1\text{ Metall/s}}$` – passives Einkommen von HQ & Mond-Außenposten bleibt unverändert bei `$+5\text{ Metall/s}$`.)*

### 4.3 Mond-Ökonomie & $^3\text{He}$-Logistik *(Mond-Ausbaustufe)*
* **Klare Planeten-Trennung:** Auf dem **Mond** gibt es **keine** Metall-Raffinerien und **keine** Radar-Außenposten; die Mond-Wirtschaft läuft über den **Mond-Außenposten (`moon_outpost`, max. 1 gleichzeitig pro Spieler, `$41 \times 41$` Bauzone, `+5` Metall/s)** und direkt auf $^3\text{He}$-Adern gebaute **$^3\text{He}$-Extraktoren**.
* **Mond-Landung:** Ein leerer **Orbital-Transporter (`$750$` Metall)** lädt am Erd-Raumhafen ein **Mond-Außenposten-Kit (`$1.000$` Metall)**, fliegt in `$15\text{ s}$` zum Mond und entfaltet dort in `$10\text{ s}$` den Mond-Außenposten (Transporter bleibt danach leer weiter nutzbar; blockiert, solange bereits 1 Mond-Außenposten existiert oder entfaltet wird).
* **Rücktransport & Fusionsboost (Erde):** Frachtkatapulte schießen alle `$30\text{ s}$` automatisch `$60\ ^3\text{He}$` zur Erde; zusätzlich unterstützt der **Orbital-Transporter** neben manuellem Großtransport (`$150\ ^3\text{He}$`) den Modus **`Auto-³He-Transport: AN / AUS`** (V1.2B: wartet auf dem Mond bis `$\ge 50\ \%$` Kapazität / `$75\ ^3\text{He}$`, liefert automatisch auf der Erde ab und pendelt zurück). Ein aktiver **Fusionsreaktor** (`$-1,5\ ^3\text{He}/\text{s}$`) liefert auf der Erde **`$+120$` Energie**, **`$+25\ \%$`** Reaktor-Output, **`$+30\ \%$`** Turm-Feuerrate und **`$+25\ \%$`** Turm-Schadensreduktion.

---

## 5. Maschinenlesbare Karten-, Zonen- & Ökonomie-Konfiguration (JSON)

```json
{
  "map": {
    "gridCols": 200,
    "gridRows": 150,
    "tileSizePx": 44,
    "hqEdgeMargin": 30,
    "pointSymmetry180": true,
    "minGroundCorridors": 3,
    "mountainFreeBorderAroundCenterNoBuild": 12,
    "defaultEarthContinent": "europa",
    "fogOfWar": {
      "mode": "two_stage",
      "terrainAlwaysVisibleDimmed": true,
      "enemyVisibleOnlyInSight": true
    },
    "zones": {
      "shape": "grid_square_aabb",
      "allowZoneOverlap": false,
      "allowEdgeAdjacency": true,
      "radarInsideHqCreatesOutpostZone": false,
      "hqBuildZone": { "buildingId": "hq", "moonBuildingId": "moon_outpost", "marginTiles": 19, "squareSize": 41 },
      "radarOutpostZone": {
        "buildingId": "radar",
        "planets": ["earth", "moon"],
        "marginTiles": 5,
        "squareSize": 12,
        "allowedBuildings": ["metal_refinery", "moon_miner", "wall", "turret_ground", "turret_aa"],
        "requiresFriendlyUnitRadiusOutsideHq": 12,
        "maxTurretsPerOutpost": 10,
        "maxRefineriesPerOutpost": 2,
        "maxMoonMinersPerOutpost": 2
      },
      "centerNoBuildZone": {
        "planets": ["earth"],
        "depositTiles": [[99, 74], [100, 74], [99, 75], [100, 75]],
        "marginTiles": 9,
        "squareSize": 20,
        "bounds": { "minX": 90, "maxX": 109, "minY": 65, "maxY": 84 },
        "blocksAllBuildings": true
      }
    },
    "spawns": {
      "1v1": {
        "teamLeft": [{ "slot": 1, "corner": "bottom_left", "hqCenter": [30, 119] }],
        "teamRight": [{ "slot": 2, "corner": "top_right", "hqCenter": [169, 30] }]
      },
      "2v2": {
        "teamLeft": [
          { "slot": 1, "corner": "bottom_left", "hqCenter": [30, 119] },
          { "slot": 2, "corner": "top_left", "hqCenter": [30, 30] }
        ],
        "teamRight": [
          { "slot": 3, "corner": "top_right", "hqCenter": [169, 30] },
          { "slot": 4, "corner": "bottom_right", "hqCenter": [169, 119] }
        ]
      }
    }
  },
  "economy": {
    "metalScope": "per_planet",
    "he3Scope": "per_planet",
    "energyScope": "per_planet",
    "startMetal": 1000,
    "startMetalMoon": 0,
    "moonOutpostStartMetal": 250,
    "startHe3": 0,
    "lowPowerPenaltyMult": 0.5,
    "lowPowerHarvestMult": 0.5,
    "lowPowerProductionMult": 0.5,
    "lowPowerBuildMult": 0.75,
    "lowPowerTurretFireRateMult": 0.5,
    "turretFiringEnergySpike": 5,
    "oreDepositsEarth": {
      "footprint": [2, 2],
      "infinite": true,
      "maxActiveHarvestersPerDeposit": 1,
      "maxAssignedHarvestersPerDeposit": 3,
      "queueIfOccupied": true,
      "tiers": {
        "tier1_start": { "countPerPlayer": 1, "distanceFromHqRange": [28, 32], "guaranteedWithinRadiusFromHq": 40, "outsideHqBuildZone": true, "payloadMetal": 180, "harvestTimeSec": 4 },
        "tier2_mid": { "countPerPlayer": 1, "payloadMetal": 180, "harvestTimeSec": 4 },
        "tier3_center": { "countGlobal": 1, "tiles": [[99, 74], [100, 74], [99, 75], [100, 75]], "payloadMetal": 400, "harvestTimeSec": 10 }
      }
    },
    "he3Boost": {
      "consumePerSec": 1.5,
      "reactorEnergyMult": 1.25,
      "turretFireRateMult": 1.30,
      "turretDamageReduction": 0.25
    }
  }
}
```