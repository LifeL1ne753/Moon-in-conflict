# Moon in Conflict – 03: Gebäudeauflistung, Werte & Details (V0_1)

> **Dokumenten-Status:** Vollständig abgeglichene Fassung `V0_1` + **Patch 6 (Version 3.6)** (inkl. **Superwaffe** `base_artillery` `$4 \times 4$`, erst ab **HQ Stufe 3**, `1.200 Fe` + `250 ³He`, `-100 MW`, max. `1`/Spieler nur in HQ-/Mond-Außenposten-Zone, `120 s` Bauzeit + `120 s` Ladephase + `240 s` Cooldown, permanente Fog-of-War-Sichtbarkeit, globaler `30 s`-Warn-Countdown, `5`-Felder-Flächenschaden & `80 %`-HQ-Schadensdeckel)

---

## 0. Verbindliche Bau-, Zonen- & Abriss-Grundregeln

Alle 14 Gebäude besitzen die Rüstungsklasse `Struktur` und werden rasterbasiert (Grid-Snapping) errichtet:

1. **HQ- & Mond-Außenposten-Bauquadrat (`$41 \times 41$` Felder):**
   * Das Erd-Hauptquartier (`hq`, **`$5 \times 5$`**, `$18$` freie Felder Rand) sowie der **Mond-Außenposten (`moon_outpost`, `$3 \times 3$`, `$19$` freie Felder Rand)** definieren jeweils ein exakt symmetrisches **`$41 \times 41$`-Bauquadrat** (`$1.681$` Felder). Alle regulären Gebäude dürfen innerhalb dieses Quadrats errichtet werden.
   * **Kein zweites Erd-HQ & max. 1 Mond-Außenposten:** Auf der **Erde** existiert pro Spieler genau das Start-HQ; ein weiteres Erd-HQ kann **nicht** gebaut werden. Auf dem **Mond** existiert statt eines Mond-HQs das eigene Gebäude **Mond-Außenposten (`moon_outpost`)**, das per Orbital-Transporter-Kit entfaltet wird und pro Spieler **maximal `$1\times$` gleichzeitig** auf dem Mond existieren oder entfaltet werden darf (blockiert in UI und autoritativ im Server).
2. **Radar-Außenposten-Bauzone (`$12 \times 12$` Felder – Erde & Mond) & Radar-Limits (V2.1):**
   * **Limits:** Pro Spieler dürfen auf der **Erde maximal `$3$` Radar-Stationen** und auf dem **Mond maximal `$1$` Radar-Station** gleichzeitig (inklusive im Bau befindlicher) existieren – blockiert im Baumenü und autoritativ im Server.
   * Eine **außerhalb der eigenen `$41 \times 41$`-Bauzone** errichtete **Radar-Station (`$2 \times 2$`)** dient auf Erde wie Mond als Expansion-Außenposten und erzeugt ein exakt symmetrisches **`$12 \times 12$`-Bauquadrat** (`$5$` Felder Baurand in jede Himmelsrichtung; `$140$` freie Baufelder).
   * **Erlaubte Außenposten-Gebäude:** Auf der Erde **`Fe`-Raffinerien (`metal_refinery`, max. `$2$`), Schutzmauern (`wall`) & Geschütztürme (max. `$10$`)**; auf dem Mond **Mond-Erzschürfer (`moon_miner`), Schutzmauern (`wall`) & Geschütztürme (max. `$10$`)**.
   * **Truppen-Bindung:** Außerhalb der eigenen HQ-/Mond-Außenposten-Zone darf eine Radar-Station nur dort gebaut werden, wo mindestens **eine eigene Einheit im Radius `$\le 12$` Felder** steht.
   * **Radar innerhalb der HQ-Bauzone:** Eine Radar-Station *innerhalb* der eigenen `$41 \times 41$`-Bauzone erzeugt **keine eigene Außenposten-Bauzone**.
   * **Zerstörung des Außenposten-Radars:** Wird ein Außenposten-Radar zerstört, verschwindet seine `$12 \times 12$`-Bauzone sofort. Bereits errichtete Gebäude bleiben jedoch stehen und funktionieren weiter.
3. **Strikte Nicht-Überschneidungsregel (AABB-Quadrate, Kante an Kante):**
   * Alle Bau- und Sperrzonen (`$41 \times 41$` HQ-/Mond-Außenposten-Zone, `$12 \times 12$` Radar-Außenposten, `$20 \times 20$` Zentrums-Sperrzone) sind achsenparallele Raster-Quadrate und dürfen sich **niemals überschneiden** (`$0$` Felder Überlappung) – erlaubt ist maximal bündiges Aneinanderliegen **Kante an Kante**.
4. **Mauer-Bau als L-Winkel, Durchgangspflicht (`>= 1` Feld frei) & Schussumleitung (V1.2B):**
   * **Schutzmauern (`wall`)** lassen sich per **Start- und Endpunkt** als lückenlose Linie oder **lückenloser L-Winkel** planen (Knickrichtung umschaltbar zwischen `horizontal → vertikal` und `vertikal → horizontal`, Gesamtkosten `$40\text{ M} \times \text{gültige Segmente}$`).
   * Vor dem Bau simuliert die 4-Wege-Breitensuche (BFS) die **gesamte geplante L-Kette gemeinsam**, sodass weder HQ, Mond-Außenposten noch Radar-Station vollständig umschlossen werden (mindestens **`$1$` begehbares Durchgangsfeld** nach außen frei).
   * Fertige Mauern blockieren Bodentruppen (`map.blocked = 2`) und lenken Bodenangriffe, deren Sichtlinie ein feindliches Mauersegment kreuzt, automatisch auf das im Weg stehende Mauersegment um. Lufteinheiten greifen ungehindert darüber hinweg an.
5. **Gebäude-Abriss / Verkauf (`50 %` Rückerstattung):**
   * Jedes eigene Gebäude (**Ausnahme: Erd-HQ & Mond-Außenposten**) kann über das Gebäude-HUD gezielt abgerissen/verkauft werden (`$3\text{ s}$` Bestätigung/Abbau, **`$50\ \%$` Metall-Rückerstattung**). Bei Abriss einer Metall-Raffinerie wird ihr zugehöriger Erzsammler ebenfalls entfernt.
6. **Verhalten bei Energiemangel & Turm-Feuerspitzen (lokal pro Planet – V2.1):**
   * Fällt die Energiebilanz auf einem Planeten unter `$0\text{ MW}$`, gelten dort folgende Effizienz-Mali: **Abbau- & Förderungsrate `-50 %` (`0,5×`)** (doppelte Erzsammler-Abbauzeit; halbe Förderungsrate bei `³He`-Extraktoren & Mond-Erzschürfern), **Rekrutierungsrate `-50 %` (`0,5×`)**, **Baurate `-25 %` (`0,75×`)** und **Verteidigungsturm-Feuerrate `-50 %` (`0,5×`)**. Beim Radar schalten Aufklärung und Minimap-Frühwarnung ab – die **`$12 \times 12$`-Bauzone bleibt jedoch bestehen**.
   * **Turm-Feuerspitzen:** Solange ein Verteidigungsturm (`turret_ground`, `turret_aa`) aktiv auf ein Ziel feuert, verursacht er **`$+5\text{ MW}$`** zusätzlichen Energieverbrauch. Sobald der Turm kein Ziel mehr bekämpft, fällt die Spitze sofort wieder weg.

---

## 1. Kerngebäude (10 Bauwerke)

| # | Gebäude | Rastergröße | Planet | Kosten (Metall) | Bauzeit | HP | Energie | Sichtweite | Voraussetzung | Funktion & Besonderheiten |
| :-: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| **1** | **Hauptquartier (HQ)** | **`$5 \times 5$`** | **Nur Erde** (Start) | Start | — | `$3.000$` | `$+30\text{ MW}$` | **`$16$`** | Startgebäude | Zentrale Erd-Kommando- & Siegstruktur; generiert `$+5\text{ Fe/s}$`; **definiert das `$41 \times 41$` HQ-Bauquadrat**. Nicht abreißbar. |
| **2** | **Mond-Außenposten (`moon_outpost`)** | `$3 \times 3$` | **Nur Mond** (Kit) | `$1.000$` *(Landekit)* | `$10\text{ s}$` *(Entfaltung)* | `$3.000$` | `$+30$` | `$12$` | Orbital-Transporter | Ersetzt das frühere Mond-HQ; **max. `$1\times$` gleichzeitig pro Spieler auf dem Mond**; generiert `$+5$` Metall/s und definiert die **`$41 \times 41$` Mond-Bauzone**. Nicht abreißbar; bei Erd-HQ-Verlust aufgedeckt. |
| **3** | **Reaktor / Kraftwerk** | `$2 \times 2$` | Erde & Mond | `$180$` | `$12\text{ s}$` | `$600$` | `$+50$` | `$6$` | HQ / Mond-Außenp. | Lokale Energieversorgung des jeweiligen Planeten. Mit aktivem $^3\text{He}$-Fusionsboost auf der Erde steigt der Output auf `$+62,5$` Energie (`+25 %`). |
| **4** | **Kaserne** | `$2 \times 2$` | Erde & Mond | `$250$` | `$16\text{ s}$` | `$800$` | `$-15$` | `$7$` | HQ / Mond-Außenp. | Produziert **Sturminfanterie** und **Raketentrupp**. |
| **5** | **Fahrzeugfabrik** | `$3 \times 2$` | Erde & Mond | `$450$` | `$24\text{ s}$` | `$1.200$` | `$-30$` | `$8$` | Kaserne | Produziert **Aufklärungs-Buggy/Rover**, **Kampfpanzer** und **Flak-Panzer**. |
| **6** | **Luftwaffenstützpunkt (Flugfeld)** | `$3 \times 2$` | Erde & Mond | `$600$` | `$28\text{ s}$` | `$1.100$` | `$-40$` | `$9$` | Fahrzeugfabrik | Produziert **Kampfdrohne/Gunship**, **Abfangjäger** und **Taktischer Transporter (Dropship)**; repariert gelandete VTOL-Einheiten. |
| **7** | **Schutzmauer (`wall`)** | `$1 \times 1$` | Erde & Mond | `$40$` | `$4\text{ s}$` | `$450$` | `$0$` | `$3$` | HQ / Mond-Außenp. | Physisches Hindernis (`map.blocked = 2`) für Bodentruppen; in HQ-, Mond-Außenposten- und **`$12 \times 12$` Radar-Außenposten-Zonen** baubar. **BFS-Durchgangspflicht (`>= 1` Feld frei)** und **Boden-Schussumleitung** (Lufteinheiten feuern darüber hinweg). |
| **8** | **Geschützturm (Boden)** | `$1 \times 1$` | Erde & Mond | `$200$` | `$10\text{ s}$` | `$550$` | `$-15$` *(+5 im Feuer)* | `$8$` | Kaserne | Stationäre Bodenabwehr (`$35\text{ DPS}$`, Panzerkanone, Reichweite `$7,0$` Felder). In HQ- und **`$12 \times 12$` Radar-Außenposten-Zonen** (max. `10` Türme/Außenposten) baubar. Verbraucht beim Feuern `$+5$` Energie; bei Energiemangel `25 %` Feuerrate; auf Erde durch $^3\text{He}$-Boost verstärkt. |
| **9** | **Geschützturm (Anti-Luft / Flak-Turm)** | `$1 \times 1$` | Erde & Mond | `$220$` | `$10\text{ s}$` | `$500$` | `$-15$` *(+5 im Feuer)* | `$9$` | Kaserne | Stationäre Luftabwehr (`$36\text{ DPS}$`, Flak `$2,0\times$` gegen Luft, Reichweite `$8,0$` Felder). In HQ- und **`$12 \times 12$` Radar-Außenposten-Zonen** (max. `10` Türme/Außenposten) baubar. Verbraucht beim Feuern `$+5$` Energie; bei Energiemangel `25 %` Feuerrate; auf Erde durch $^3\text{He}$-Boost verstärkt. |
| **10** | **Radar-Station (inkl. Außenposten)** | `$2 \times 2$` | Erde & Mond | `$350\text{ Fe}$` | `$20\text{ s}$` | `$650$` | `$-25\text{ MW}$` | **`$18$`** | HQ / Mond-Außenp. | Große Aufklärungsreichweite (`$18$` Felder); Frühwarnungen auf Minimap; Voraussetzung für Raumhafen. **Max. `$3$` auf Erde, max. `$1$` auf Mond.** Außerhalb der `$41 \times 41$`-Zone (Truppen `$\le 12$` Felder) erzeugt sie eine `$12 \times 12$`-Bauzone (Erde: Raffinerien/Mauer/Türme; Mond: Erzschürfer/Mauer/Türme). |

---

## 2. Ressourcen- & Spezialgebäude (4 Bauwerke)

| # | Gebäude | Rastergröße | Planet | Kosten (Metall) | Bauzeit | HP | Energie | Sichtweite | Voraussetzung | Funktion & Besonderheiten |
| :-: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| **11** | **Metall-Raffinerie** | `$2 \times 2$` | **Nur Erde** | `$300$` | `$18\text{ s}$` | `$900$` | `$-15$` | `$7$` | HQ (in HQ- oder Radar-Außenposten-Bauzone) | **Wird frei in HQ- oder Radar-Außenposten-Bauzone gebaut (nicht auf der Erzader).** Entsendet automatisch **1 unsteuerbaren Erzsammler** (1. gratis; Respawn `$100$` Metall / `$12\text{ s}$` mit Toggle **`Auto-Respawn: AN / AUS`**; Suchradius `$35$` Felder, max. `$3$` Sammler/Quelle). |
| **12** | **Raumhafen** *(Mond-Ausbaustufe)* | **`$6 \times 6$`** | **Nur Erde** | `$900\text{ Fe}$` | `$40\text{ s}$` | `$1.800$` | `$-60\text{ MW}$` | `$10$` | Flugfeld & Radar | Tor zum Mond: Produziert **Orbital-Transporter**, belädt **Mond-Außenposten-Kits (`$1.000\text{ Fe}$`)**, startet Mond-Missionen und empfängt $^3\text{He}$-Lieferungen. |
| **13** | **$^3\text{He}$-Extraktor & Frachtkatapult** *(Mond-Ausbaustufe)* | `$3 \times 2$` | **Nur Mond** | `$550$` | `$25\text{ s}$` | `$1.000$` | `$-35$` | `$8$` | Mond-Außenposten (direkt auf $^3\text{He}$-Ader) | Fördert **`$+2,0\ ^3\text{He}/\text{s}$`** aus Mond-Regolith und schießt alle **`$30\text{ s}$`** automatisch eine Frachtkapsel (`$60\ ^3\text{He}$`) per elektromagnetischem Katapult zurück zur Erde. |
| **14** | **Fusionsreaktor / Labor** *(Mond-Ausbaustufe)* | `$2 \times 2$` | **Nur Erde** | `$750$` | `$30\text{ s}$` | `$1.100$` | `$+120$` *(aktiv)* | `$8$` | Raumhafen | Verbraucht **`$1,5\ ^3\text{He}/\text{s}$`** aus dem Erd-Vorrat und aktiviert den **Helium-3-Basisboost** (Energie + Verteidigung auf der Erde). Ohne $^3\text{He}$-Vorrat liefert er `$+20$` Grundenergie ohne Boost. |
| **15** | **Superwaffe (`base_artillery`)** *(Patch 5/6 · V3.6)* | **`$4 \times 4$`** | Erde & Mond *(nur HQ-/AP-Zone)* | **`$1.200\text{ Fe}$` + `$250\ ^3\text{He}$`** | **`$120\text{ s}$`** | `$1.600$` | **`$-100\text{ MW}$`** | `$10$` | **HQ Stufe 3** *(max. `1`/Spieler)* | **Superwaffe mit globaler Reichweite:** Erst ab **HQ Stufe 3** freigeschaltet & baubar. Nach `120 s` Bauzeit folgt automatisch eine **`120 s` Ladephase**, nach jedem Schuss **`240 s` Cooldown**. Ab Baubeginn für alle Gegner permanent sichtbar (durchbricht FoW); die letzten **`30 s`** vor Feuerbereitschaft laufen als globaler HUD-Countdown für alle Gegner. Einschlag verursacht **`5`-Felder-Flächenschaden**, gedeckelt auf **max. `80 %` der max. HP eines HQ (`hq`/`moon_outpost`)**. |

---

## 3. Visuelle Top-Down-Details aller 14 Gebäude (`$90^\circ$` Vogelperspektive)

Alle Gebäude nutzen metallisch-schiefergraue Dächer (`#2B3544` / `#384457`), dicke dunkle Outlines (`#0B0F17`), diagonale gelb-schwarze Warnstreifen an Lade- und Gefahrenzonen sowie leuchtende Teamfarben-Akzente:

1. **Hauptquartier (HQ):** 4 kreisförmige Eck-Kühlturbinen mit Teamfarben-Ringen, diagonale Warnstreifen oben und unten, zentraler quadratischer Leuchtkern.
2. **Mond-Außenposten (`moon_outpost`):** Achteckiger Druckrumpf mit 4 diagonalen Landestützen (Warnkappen an den Landefüßen), seitlichen Thermal-/Solar-Flügeln und pulsierendem Teamfarben-Leuchtdom (`M-AP`).
3. **Reaktor / Kraftwerk:** Zentrales, kreisförmiges Reaktorbecken mit segmentiertem Teamfarben-Ring und leuchtendem Kern, Warnstreifen am Südrand.
4. **Kaserne:** Zweigeteilter Komplex aus Mannschaftstrakt (oben, mit Teamfarben-Statusleisten) und gestricheltem Exerzier-/Sammelplatz (unten).
5. **Fahrzeugfabrik:** Breite Produktionshalle mit Warnstreifen an Nord- und Südkante sowie zwei parallelen Montagestraßen im Inneren.
6. **Luftwaffenstützpunkt (Flugfeld):** **Verbindliches Detail:** Markante, durchgehend **leuchtende Neon-Begrenzungslinie in Teamfarbe** entlang der Start- und Landebahn, gestrichelte Mittellinie, Richtungspfeil und Warnstreifen-Randzone.
7. **Schutzmauer (`wall`):** Kompaktes `$1 \times 1$`-Panzersegment mit gelb-schwarzen Warnkanten oben/unten, verstärkter Mittelstrebe, 4 Eckbolzen und leuchtender Teamfarben-Energiefuge.
8. **Geschützturm (Boden):** Kompakter `$1 \times 1$`-Sockel mit Warnstreifen, drehbarer schwerer Einzelkanone und Teamfarben-Statuspunkt.
9. **Geschützturm (Anti-Luft):** Kompakter `$1 \times 1$`-Sockel mit Teamfarben-Drehring und Zwillings-Flak-Läufen.
10. **Radar-Station:** Großer kreisförmiger Sensor-Dom mit konzentrischen Teamfarben-Ringen und kontinuierlich rotierendem Radar-Sweep.
11. **Metall-Raffinerie:** Industrie-Plattform mit zwei großen kreisförmigen Erz-Silos, Warnstreifen-Andockrampe für den autonomen Erzsammler und Teamfarben-Füllstandsleiste.
12. **Raumhafen:** Massives `$3 \times 3$`-Startpad mit runder, leuchtender Startgrube in der Mitte und 4 symmetrischen Haltearmen.
13. **$^3\text{He}$-Extraktor & Frachtkatapult:** Linke Seite mit rundem Regolith-Bohrkopf; rechte Seite mit zweispuriger, leuchtender elektromagnetischer Katapult-Schiene und sichtbarer Startkapsel.
14. **Fusionsreaktor:** Quadratischer Schutzbunker mit doppeltem, leuchtendem Plasmaring und strahlend weiß-farbigem Fusionskern.
15. **Superwaffe (`base_artillery`, Patch 5/6 · V3.6):** Massive `$4 \times 4$`-Bunkerplattform (ab **HQ Stufe 3**) mit 4 hydraulischen Eck-Stabilisatoren, Warnstreifen-Rand, leuchtendem Kondensator-Drehring, überschwerem Langstrecken-Rohr und permanentem Minimap-Leuchtmarker.

---

## 4. Tech-Tree (Abhängigkeiten) & Bauzonen-Regel

```text
Start: Hauptquartier (HQ) [41x41 HQ-Bauquadrat; kein 2. Erd-HQ]
 ├── Reaktor / Kraftwerk
 ├── Schutzmauer (wall) [HQ-Zone & 12x12 Radar-Außenposten; BFS >= 1 Durchgang]
 ├── Metall-Raffinerie [HQ-Zone & 12x12 Radar-Außenposten -> spawnt Erzsammler]
 ├── Radar-Station [außerhalb HQ auf Erde: 12x12 Außenposten für Raff., Mauer, Türme] ──┐
 └── Kaserne                                                                             │
      ├── Geschützturm (Boden & Anti-Luft) [HQ-Zone & 12x12 Radar-Außenposten]           │
      └── Fahrzeugfabrik                                                                 │
           └── Luftwaffenstützpunkt ─────────────────────────────────────────────────────┼──► Raumhafen (nur Erde)
                                                                                         │     ├── Orbital-Transporter ──► Mond-Außenposten (max. 1, 41x41) ──► ³He-Extraktor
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
    "maxMoonOutpostsPerPlayer": 1,
    "maxMoonMinersPerPlayer": 2,
    "maxEarthRadarsPerPlayer": 3,
    "maxMoonRadarsPerPlayer": 1,
    "maxBaseArtilleryPerPlayer": 1,
    "lowPowerKeepsRadarBuildZone": true,
    "wallRequiresMinPassageTiles": 1
  },
  "buildings": {
    "hq": { "size": [5, 5], "planets": ["earth"], "buildableOnEarth": false, "hp": 3000, "energy": 30, "sight": 16, "passiveMetalPerSec": 5, "sellable": false, "definesBuildZone": true, "buildZoneSquareSize": 41, "buildZoneMargin": 18 },
    "moon_outpost": { "size": [3, 3], "planets": ["moon"], "buildableOnEarth": false, "moonKitCost": 1000, "moonDeploySec": 10, "maxPerPlayerOnMoon": 1, "hp": 3000, "energy": 30, "sight": 12, "passiveMetalPerSec": 5, "sellable": false, "definesBuildZone": true, "buildZoneSquareSize": 41, "buildZoneMargin": 19, "moonExpansionFeature": true },
    "moon_miner": { "size": [2, 2], "planets": ["moon"], "cost": 400, "buildTime": 10, "hp": 900, "energy": -20, "sight": 8, "passiveMetalPerSec": 10, "sellable": true, "requires": ["moon_outpost"], "allowedInOutpostZone": true, "maxPerPlayerOnMoon": 2, "moonExpansionFeature": true },
    "reactor": { "size": [2, 2], "planets": ["earth", "moon"], "cost": 180, "buildTime": 12, "hp": 600, "energy": 50, "sight": 6, "sellable": true, "requires": ["hq"] },
    "barracks": { "size": [2, 2], "planets": ["earth", "moon"], "cost": 250, "buildTime": 16, "hp": 800, "energy": -15, "sight": 7, "sellable": true, "requires": ["hq"] },
    "factory": { "size": [3, 2], "planets": ["earth", "moon"], "cost": 450, "buildTime": 24, "hp": 1200, "energy": -30, "sight": 8, "sellable": true, "requires": ["barracks"] },
    "airfield": { "size": [3, 2], "planets": ["earth", "moon"], "cost": 600, "buildTime": 28, "hp": 1100, "energy": -40, "sight": 9, "sellable": true, "requires": ["factory"] },
    "wall": { "size": [1, 1], "planets": ["earth", "moon"], "cost": 40, "buildTime": 4, "hp": 450, "energy": 0, "sight": 3, "sellable": true, "requires": ["hq"], "allowedInOutpostZone": true, "blocksGroundLineOfFire": true },
    "turret_ground": { "size": [1, 1], "planets": ["earth", "moon"], "cost": 200, "buildTime": 10, "hp": 550, "energy": -15, "firingEnergySpike": 5, "sight": 8, "sellable": true, "requires": ["barracks"], "allowedInOutpostZone": true, "dps": 35, "weapon": "cannon", "range": 7.0 },
    "turret_aa": { "size": [1, 1], "planets": ["earth", "moon"], "cost": 220, "buildTime": 10, "hp": 500, "energy": -15, "firingEnergySpike": 5, "sight": 9, "sellable": true, "requires": ["barracks"], "allowedInOutpostZone": true, "dps": 36, "weapon": "flak", "range": 8.0 },
    "radar": { "size": [2, 2], "planets": ["earth", "moon"], "cost": 350, "buildTime": 20, "hp": 650, "energy": -25, "sight": 18, "sellable": true, "requires": ["hq"], "maxPerPlayerOnEarth": 3, "maxPerPlayerOnMoon": 1, "canPlaceOutsideHqOnEarth": true, "canPlaceOutsideHqOnMoon": true, "outsideHqRequiresFriendlyUnitRadius": 12, "outpostZoneSquareSize": 12, "outpostZoneMargin": 5, "outpostAllowedBuildings": ["metal_refinery", "moon_miner", "wall", "turret_ground", "turret_aa"], "radarInsideHqCreatesOutpostZone": false },
    "metal_refinery": { "size": [2, 2], "planets": ["earth"], "cost": 300, "buildTime": 18, "hp": 900, "energy": -15, "sight": 7, "sellable": true, "requires": ["hq"], "allowedInOutpostZone": true, "spawnsHarvester": "ore_harvester", "harvesterAutoRespawnDefault": true },
    "spaceport": { "size": [6, 6], "planets": ["earth"], "cost": 900, "buildTime": 40, "hp": 1800, "energy": -60, "sight": 10, "sellable": true, "requires": ["airfield", "radar"], "moonExpansionFeature": true },
    "he3_extractor": { "size": [3, 2], "planets": ["moon"], "cost": 550, "buildTime": 25, "hp": 1000, "energy": -35, "sight": 8, "sellable": true, "requires": ["moon_outpost"], "he3PerSec": 2.0, "catapultIntervalSec": 30, "catapultPayload": 60, "requiresDeposit": "he3", "moonExpansionFeature": true },
    "fusion_reactor": { "size": [2, 2], "planets": ["earth"], "cost": 750, "buildTime": 30, "hp": 1100, "energy": 120, "energyIdle": 20, "sight": 8, "sellable": true, "requires": ["spaceport"], "he3ConsumePerSec": 1.5, "boostEnergyMult": 1.25, "boostTurretFireRateMult": 1.30, "boostTurretDamageReduction": 0.25, "moonExpansionFeature": true },
    "base_artillery": { "size": [4, 4], "planets": ["earth", "moon"], "cost": 1200, "costHe3": 250, "buildTime": 120, "hp": 1600, "shield": 350, "energy": -100, "sight": 10, "sellable": true, "requires": ["hq"], "requiresHqLevel": 3, "allowedInOutpostZone": false, "maxPerPlayer": 1, "alwaysVisibleToEnemies": true, "initialChargeSec": 120, "fireCooldownSec": 240, "warningThresholdSec": 30, "flightTimeSec": 2.4, "splashRadiusTiles": 5, "baseDamage": 2500, "hqMaxHpDamageRatio": 0.8 }
  }
}
```