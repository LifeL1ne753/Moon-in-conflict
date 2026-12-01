# Moon in Conflict – 03: Gebäudeauflistung, Werte & Details (V0_1)

> **Dokumenten-Status:** Vollständig abgeglichene Fassung `V0_1` (HQ-Bauquadrat `$41 \times 41$`, Radar-Außenposten `$12 \times 12$` nur für Raffinerien, strikte Nicht-Überschneidungsregel, Gebäude-Verkauf, autonomer Erzsammler, getrennte Erd-/Mond-Rollen)

---

## 0. Verbindliche Bau-, Zonen- & Abriss-Grundregeln

Alle 12 Gebäude besitzen die Rüstungsklasse `Struktur` und werden rasterbasiert (Grid-Snapping) errichtet:

1. **HQ-Bauquadrat (`$41 \times 41$` Felder):**
   * Jedes Hauptquartier (`$3 \times 3$`) definiert ein exakt symmetrisches **`$41 \times 41$`-Bauquadrat** (`$19$` freie Felder Rand in alle 4 Himmelsrichtungen; `$1.681$` Felder). Alle regulären Gebäude dürfen innerhalb dieses Quadrats errichtet werden.
   * **Kein zweites Erd-HQ:** Auf der **Erde** existiert pro Spieler genau das Start-HQ; ein weiteres Erd-HQ kann **nicht** gebaut werden. Neue HQs sind ausschließlich als **Mond-HQs** (per Orbital-Transporter-Bausatz) auf dem Mond möglich.
2. **Radar-Außenposten-Bauzone (`$12 \times 12$` Felder – exklusiv auf der Erde):**
   * Eine **außerhalb der eigenen HQ-Bauzone** errichtete **Radar-Station (`$2 \times 2$`)** dient als Expansion-Außenposten und erzeugt ein exakt symmetrisches **`$12 \times 12$`-Bauquadrat** (`$5$` Felder Baurand in jede Himmelsrichtung; `$140$` freie Baufelder).
   * **Strikte Gebäudebeschränkung:** In einer Radar-Außenposten-Bauzone dürfen **ausschließlich Metall-Raffinerien** errichtet werden (keine Türme, keine Kraftwerke, keine Produktionsgebäude) – Außenposten müssen zwingend durch **mobile Truppen** verteidigt werden!
   * **Truppen-Bindung:** Außerhalb der eigenen HQ-Bauzone darf eine Radar-Station nur dort gebaut werden, wo mindestens **eine eigene Einheit im Radius `$\le 12$` Felder** steht (verhindert blindes Spionage-Bauen).
   * **Radar innerhalb der HQ-Bauzone:** Eine Radar-Station *innerhalb* der eigenen `$41 \times 41$` HQ-Bauzone (z. B. als sichere Voraussetzung für den Raumhafen) erzeugt **keine eigene Außenposten-Bauzone**.
   * **Zerstörung des Außenposten-Radars:** Wird ein Außenposten-Radar zerstört, verschwindet seine `$12 \times 12$`-Bauzone sofort. Bereits errichtete **Metall-Raffinerien bleiben jedoch stehen** und sammeln normal weiter. Bei einem späteren Wiederaufbau des Radars blockieren verwaiste Raffinerien oder einzelne Bergfelder im `$5$`-Felder-Rand die Platzierung **nicht** – lediglich die `$2 \times 2$` Grundfläche des Radars selbst muss frei und begehbar sein.
3. **Strikte Nicht-Überschneidungsregel (AABB-Quadrate, Kante an Kante):**
   * Alle Bau- und Sperrzonen (`$41 \times 41$` HQ-Zone, `$12 \times 12$` Radar-Außenposten, `$20 \times 20$` Zentrums-Sperrzone) sind achsenparallele Raster-Quadrate und dürfen sich **niemals überschneiden** (`$0$` Felder Überlappung) – erlaubt ist maximal bündiges Aneinanderliegen **Kante an Kante**.
4. **Gebäude-Abriss / Verkauf (`50 %` Rückerstattung):**
   * Jedes eigene Gebäude (**Ausnahme: Hauptquartier**) kann über das Gebäude-HUD gezielt abgerissen/verkauft werden (`$3\text{ s}$` Bestätigung/Abbau, **`$50\ \%$` Metall-Rückerstattung**). Bei Abriss einer Metall-Raffinerie wird ihr zugehöriger Erzsammler ebenfalls entfernt.
5. **Verhalten bei Energiemangel (lokal pro Planet):**
   * Fällt die Energiebilanz auf einem Planeten unter `$0$`, sinken dort Bau-, Produktions-, Sammler-Respawn-Geschwindigkeit und Turm-Feuerrate um **`$-50\ \%$`**. Beim Radar schalten Aufklärung und Minimap-Frühwarnung ab – die **`$12 \times 12$`-Bauzone bleibt jedoch bestehen**.

---

## 1. Kerngebäude (8 Bauwerke)

| # | Gebäude | Rastergröße | Planet | Kosten (Metall) | Bauzeit | HP | Energie | Sichtweite | Voraussetzung | Funktion & Besonderheiten |
| :-: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| **1** | **Hauptquartier (HQ)** | `$3 \times 3$` | Erde (Start) & Mond (Bausatz) | Start / `$1.000$` *(Mond-Bausatz)* | `$10\text{ s}$` *(Entfaltung Mond)* | `$3.000$` | `$+30$` | `$12$` | Startgebäude / Orbital-Transporter | Zentrale Kommando- & Siegstruktur; generiert `$+5$` Metall/s Grundeinkommen; **definiert das `$41 \times 41$` HQ-Bauquadrat**. Nicht abreißbar. Zerstörung aller gegnerischen HQs = Sieg. |
| **2** | **Reaktor / Kraftwerk** | `$2 \times 2$` | Erde & Mond | `$180$` | `$12\text{ s}$` | `$600$` | `$+50$` | `$6$` | HQ | Lokale Energieversorgung des jeweiligen Planeten. Mit aktivem $^3\text{He}$-Fusionsboost auf der Erde steigt der Output auf `$+62,5$` Energie (`+25 %`). |
| **3** | **Kaserne** | `$2 \times 2$` | Erde & Mond | `$250$` | `$16\text{ s}$` | `$800$` | `$-15$` | `$7$` | HQ | Produziert **Sturminfanterie** und **Raketentrupp**. |
| **4** | **Fahrzeugfabrik** | `$3 \times 2$` | Erde & Mond | `$450$` | `$24\text{ s}$` | `$1.200$` | `$-30$` | `$8$` | Kaserne | Produziert **Aufklärungs-Buggy/Rover**, **Kampfpanzer** und **Flak-Panzer**. |
| **5** | **Luftwaffenstützpunkt (Flugfeld)** | `$3 \times 2$` | Erde & Mond | `$600$` | `$28\text{ s}$` | `$1.100$` | `$-40$` | `$9$` | Fahrzeugfabrik | Produziert **Kampfdrohne/Gunship**, **Abfangjäger** und **Taktischer Transporter (Dropship)**; repariert gelandete VTOL-Einheiten. |
| **6** | **Geschützturm (Boden)** | `$1 \times 1$` | Erde & Mond | `$200$` | `$10\text{ s}$` | `$550$` | `$-15$` | `$8$` | Kaserne | Stationäre Bodenabwehr (`$35\text{ DPS}$`, Panzerkanone, Reichweite `$7,0$` Felder). Nur in HQ-Bauzonen baubar. Auf der Erde durch $^3\text{He}$-Boost verstärkt. |
| **7** | **Geschützturm (Anti-Luft / Flak-Turm)** | `$1 \times 1$` | Erde & Mond | `$220$` | `$10\text{ s}$` | `$500$` | `$-15$` | `$9$` | Kaserne | Stationäre Luftabwehr (`$36\text{ DPS}$`, Flak `$2,0\times$` gegen Luft, Reichweite `$8,0$` Felder). Nur in HQ-Bauzonen baubar. Auf der Erde durch $^3\text{He}$-Boost verstärkt. |
| **8** | **Radar-Station (inkl. Außenposten)** | `$2 \times 2$` | Erde & Mond *(Außenposten-Zone nur Erde)* | `$350$` | `$20\text{ s}$` | `$650$` | `$-25$` | **`$18$`** | HQ auf dem Planeten | Große Aufklärungsreichweite (`$18$` Felder – deckt an der `$20 \times 20$` Zentrums-Sperrzone die `$2 \times 2$` Zentrumsquelle + `$1$` weiteres Feld dahinter komplett auf); Frühwarnungen auf Minimap; Voraussetzung für Raumhafen. **Auf der Erde außerhalb der HQ-Bauzone (Truppen `$\le 12$` Felder) erzeugt sie eine `$12 \times 12$`-Bauzone für Metall-Raffinerien.** |

---

## 2. Ressourcen- & Spezialgebäude (4 Bauwerke)

| # | Gebäude | Rastergröße | Planet | Kosten (Metall) | Bauzeit | HP | Energie | Sichtweite | Voraussetzung | Funktion & Besonderheiten |
| :-: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| **9** | **Metall-Raffinerie** | `$2 \times 2$` | **Nur Erde** | `$300$` | `$18\text{ s}$` | `$900$` | `$-15$` | `$7$` | HQ (in HQ- oder Radar-Außenposten-Bauzone) | **Wird frei in HQ- oder Radar-Außenposten-Bauzone gebaut (nicht auf der Erzader).** Entsendet automatisch **1 unsteuerbaren Erzsammler** (1. gratis; Respawn `$100$` Metall / `$12\text{ s}$` mit Toggle **`Auto-Respawn: AN / AUS`**; Suchradius `$35$` Felder). |
| **10** | **Raumhafen** *(Mond-Ausbaustufe)* | `$3 \times 3$` | **Nur Erde** | `$900$` | `$40\text{ s}$` | `$1.800$` | `$-60$` | `$10$` | Flugfeld & Radar | Tor zum Mond: Produziert **Orbital-Transporter**, belädt Mond-HQ-Bausätze (`$1.000$` Metall), startet Mond-Missionen und empfängt $^3\text{He}$-Lieferungen. |
| **11** | **$^3\text{He}$-Extraktor & Frachtkatapult** *(Mond-Ausbaustufe)* | `$3 \times 2$` | **Nur Mond** | `$550$` | `$25\text{ s}$` | `$1.000$` | `$-35$` | `$8$` | Mond-HQ (direkt auf $^3\text{He}$-Ader) | Fördert **`$+2,0\ ^3\text{He}/\text{s}$`** aus Mond-Regolith und schießt alle **`$30\text{ s}$`** automatisch eine Frachtkapsel (`$60\ ^3\text{He}$`) per elektromagnetischem Katapult zurück zur Erde. |
| **12** | **Fusionsreaktor** *(Mond-Ausbaustufe)* | `$2 \times 2$` | **Nur Erde** | `$750$` | `$30\text{ s}$` | `$1.100$` | `$+120$` *(aktiv)* | `$8$` | Raumhafen | Verbraucht **`$1,5\ ^3\text{He}/\text{s}$`** aus dem Erd-Vorrat und aktiviert den **Helium-3-Basisboost** (Energie + Verteidigung auf der Erde). Ohne $^3\text{He}$-Vorrat liefert er `$+20$` Grundenergie ohne Boost. |

---

## 3. Visuelle Top-Down-Details aller 12 Gebäude (`$90^\circ$` Vogelperspektive)

Alle Gebäude nutzen metallisch-schiefergraue Dächer (`#2B3544` / `#384457`), dicke dunkle Outlines (`#0B0F17`), diagonale gelb-schwarze Warnstreifen an Lade- und Gefahrenzonen sowie leuchtende Teamfarben-Akzente:

1. **Hauptquartier (HQ):** 4 kreisförmige Eck-Kühlturbinen mit Teamfarben-Ringen, diagonale Warnstreifen oben und unten, zentraler quadratischer Leuchtkern.
2. **Reaktor / Kraftwerk:** Zentrales, kreisförmiges Reaktorbecken mit segmentiertem Teamfarben-Ring und leuchtendem Kern, Warnstreifen am Südrand.
3. **Kaserne:** Zweigeteilter Komplex aus Mannschaftstrakt (oben, mit Teamfarben-Statusleisten) und gestricheltem Exerzier-/Sammelplatz (unten).
4. **Fahrzeugfabrik:** Breite Produktionshalle mit Warnstreifen an Nord- und Südkante sowie zwei parallelen Montagestraßen im Inneren.
5. **Luftwaffenstützpunkt (Flugfeld):** **Verbindliches Detail:** Markante, durchgehend **leuchtende Neon-Begrenzungslinie in Teamfarbe** entlang der Start- und Landebahn, gestrichelte Mittellinie, Richtungspfeil und Warnstreifen-Randzone.
6. **Geschützturm (Boden):** Kompakter `$1 \times 1$`-Sockel mit Warnstreifen, drehbarer schwerer Einzelkanone und Teamfarben-Statuspunkt.
7. **Geschützturm (Anti-Luft):** Kompakter `$1 \times 1$`-Sockel mit Teamfarben-Drehring und Zwillings-Flak-Läufen.
8. **Radar-Station:** Großer kreisförmiger Sensor-Dom mit konzentrischen Teamfarben-Ringen und kontinuierlich rotierendem Radar-Sweep.
9. **Metall-Raffinerie:** Industrie-Plattform mit zwei großen kreisförmigen Erz-Silos, Warnstreifen-Andockrampe für den autonomen Erzsammler und Teamfarben-Füllstandsleiste.
10. **Raumhafen:** Massives `$3 \times 3$`-Startpad mit runder, leuchtender Startgrube in der Mitte und 4 symmetrischen Haltearmen.
11. **$^3\text{He}$-Extraktor & Frachtkatapult:** Linke Seite mit rundem Regolith-Bohrkopf; rechte Seite mit zweispuriger, leuchtender elektromagnetischer Katapult-Schiene und sichtbarer Startkapsel.
12. **Fusionsreaktor:** Quadratischer Schutzbunker mit doppeltem, leuchtendem Plasmaring und strahlend weiß-farbigem Fusionskern.

---

## 4. Tech-Tree (Abhängigkeiten) & Bauzonen-Regel

```text
Start: Hauptquartier (HQ) [definiert 41x41 HQ-Bauquadrat; kein 2. Erd-HQ]
 ├── Reaktor / Kraftwerk
 ├── Metall-Raffinerie (in HQ-Zone oder 12x12 Radar-Außenposten -> spawnt Erzsammler)
 ├── Radar-Station [außerhalb HQ auf Erde: 12x12 Außenposten-Zone nur für Raffinerien] ──┐
 └── Kaserne                                                                             │
      ├── Geschützturm (Boden & Anti-Luft) [nur HQ-Zone]                                 │
      └── Fahrzeugfabrik                                                                 │
           └── Luftwaffenstützpunkt ─────────────────────────────────────────────────────┼──► Raumhafen (nur Erde, Mond-Ausbaustufe)
                                                                                         │     ├── Orbital-Transporter ──► Mond-HQ (41x41) ──► ³He-Extraktor
                                                                                         │     └── Fusionsreaktor (nur Erde, nutzt ³He)
```

---

## 5. Maschinenlesbare JSON-Konfiguration (Gebäude für Gemini 4 Neon)

```json
{
  "buildingRules": {
    "sellRefundRatio": 0.5,
    "sellConfirmSec": 3.0,
    "allowSecondEarthHq": false,
    "lowPowerKeepsRadarBuildZone": true
  },
  "buildings": {
    "hq": { "size": [3, 3], "planets": ["earth", "moon"], "buildableOnEarth": false, "moonKitCost": 1000, "moonDeploySec": 10, "hp": 3000, "energy": 30, "sight": 12, "passiveMetalPerSec": 5, "sellable": false, "definesBuildZone": true, "buildZoneSquareSize": 41, "buildZoneMargin": 19 },
    "reactor": { "size": [2, 2], "planets": ["earth", "moon"], "cost": 180, "buildTime": 12, "hp": 600, "energy": 50, "sight": 6, "sellable": true, "requires": ["hq"] },
    "barracks": { "size": [2, 2], "planets": ["earth", "moon"], "cost": 250, "buildTime": 16, "hp": 800, "energy": -15, "sight": 7, "sellable": true, "requires": ["hq"] },
    "factory": { "size": [3, 2], "planets": ["earth", "moon"], "cost": 450, "buildTime": 24, "hp": 1200, "energy": -30, "sight": 8, "sellable": true, "requires": ["barracks"] },
    "airfield": { "size": [3, 2], "planets": ["earth", "moon"], "cost": 600, "buildTime": 28, "hp": 1100, "energy": -40, "sight": 9, "sellable": true, "requires": ["factory"] },
    "turret_ground": { "size": [1, 1], "planets": ["earth", "moon"], "cost": 200, "buildTime": 10, "hp": 550, "energy": -15, "sight": 8, "sellable": true, "requires": ["barracks"], "dps": 35, "weapon": "cannon", "range": 7.0 },
    "turret_aa": { "size": [1, 1], "planets": ["earth", "moon"], "cost": 220, "buildTime": 10, "hp": 500, "energy": -15, "sight": 9, "sellable": true, "requires": ["barracks"], "dps": 36, "weapon": "flak", "range": 8.0 },
    "radar": { "size": [2, 2], "planets": ["earth", "moon"], "cost": 350, "buildTime": 20, "hp": 650, "energy": -25, "sight": 18, "sellable": true, "requires": ["hq"], "canPlaceOutsideHqOnEarth": true, "outsideHqRequiresFriendlyUnitRadius": 12, "outpostZoneSquareSize": 12, "outpostZoneMargin": 5, "outpostAllowedBuildings": ["metal_refinery"], "radarInsideHqCreatesOutpostZone": false },
    "metal_refinery": { "size": [2, 2], "planets": ["earth"], "cost": 300, "buildTime": 18, "hp": 900, "energy": -15, "sight": 7, "sellable": true, "requires": ["hq"], "allowedInOutpostZone": true, "spawnsHarvester": "ore_harvester", "harvesterAutoRespawnDefault": true },
    "spaceport": { "size": [3, 3], "planets": ["earth"], "cost": 900, "buildTime": 40, "hp": 1800, "energy": -60, "sight": 10, "sellable": true, "requires": ["airfield", "radar"], "moonExpansionFeature": true },
    "he3_extractor": { "size": [3, 2], "planets": ["moon"], "cost": 550, "buildTime": 25, "hp": 1000, "energy": -35, "sight": 8, "sellable": true, "requires": ["hq"], "he3PerSec": 2.0, "catapultIntervalSec": 30, "catapultPayload": 60, "requiresDeposit": "he3", "moonExpansionFeature": true },
    "fusion_reactor": { "size": [2, 2], "planets": ["earth"], "cost": 750, "buildTime": 30, "hp": 1100, "energy": 120, "energyIdle": 20, "sight": 8, "sellable": true, "requires": ["spaceport"], "he3ConsumePerSec": 1.5, "boostEnergyMult": 1.25, "boostTurretFireRateMult": 1.30, "boostTurretDamageReduction": 0.25, "moonExpansionFeature": true }
  }
}
```