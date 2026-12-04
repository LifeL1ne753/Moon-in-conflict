# Moon in Conflict – 04: Anforderungen an Bedienung & Steuerung (V0_1)

> **Dokumenten-Status:** Vollständig abgeglichene Fassung `V0_1` + **Patch 6 (Version 3.6)** (Mobile-First- & PC-Spezifikation inklusive einklappbarer Minimap, Superwaffen-Zielwahl ab HQ Stufe 3, Radar-Außenposten-Vorschau, autonomem Erzsammler, Raffinerie-Toggle, Gebäude-Abriss und Fog-of-War)
> **Leitprinzip:** Die Steuerung ist vorrangig für **Touchscreens (Smartphone & Tablet)** optimiert, funktioniert aber nahtlos mit **Maus & Tastatur am PC**. Versehentliche Bewegungsbefehle beim Verschieben der Karte oder versehentliches Abwählen von Truppen müssen durch klare Eingaberegeln ausgeschlossen sein.

---

## 1. Verbindliche Eingabe-Matrix (Touch & PC)

| Aktion | Touch (Smartphone / Tablet) | Maus & Tastatur (PC) | Verbindliche Verhaltensregel |
| :--- | :--- | :--- | :--- |
| **Karte verschieben (Pan)** | Finger gedrückt halten & ziehen | **Linke, rechte oder mittlere Maustaste** gedrückt halten & ziehen *(alternativ `WASD` / Pfeiltasten)* | Muss **immer** funktionieren – **sowohl ohne ausgewählte Einheit als auch bei aktiv ausgewählten Einheiten**. Darf niemals einen Bewegungsbefehl auslösen (V1.2A). |
| **Gruppenauswahl (Rahmen / Lasso – V1.2A)** | **Lasso-Button** im unteren HUD gedrückt halten & mit zweitem Finger Einheiten frei einkreisen | **`Shift` + Linke Maustaste** gedrückt halten (`>= 10 px`) & rechteckigen Auswahlrahmen in Teamfarbe aufziehen | Wählt alle eigenen steuerbaren Einheiten im Rahmen bzw. Lasso-Polygon aus (**ignoriert autonome Erzsammler**). Auf Touch sperrt gedrücktes „Lasso“ temporär das Verschieben. |
| **Zoomen** | Zwei-Finger-Pinch oder `+`/`−`-Buttons | Mausrad oder `+`/`−`-Buttons | Stufenloser Zoom über die 2D-Karte; *(in der Mond-Ausbaustufe beim maximalen Herauszoomen Übergang in die 3D-Orbit-Ansicht)*. |
| **Einzelne Einheit auswählen** | **1× kurzes Tippen** auf eigene Einheit | **1× kurzer Linksklick** auf eigene Einheit | Markiert die Einheit mit Auswahlring in Teamfarbe und öffnet Detailinfos in der unteren Leiste. Großzügige Touch-Hitbox (`+14–18 px` skaliert zum Zoom). **Sonderregel Erzsammler:** Antippen zeigt nur Status-Infos (HP, Ladung, Zielquelle), erteilt aber **keine** Bewegungs-/Angriffsbefehle. |
| **Alle sichtbaren Einheiten desselben Typs auswählen** | **2× schnelles Tippen (Doppeltipp)** auf eine Einheit (`< 380 ms`) | **Doppelklick (links)** auf eine Einheit *(alternativ Button „Alle sichtbaren dieses Typs“)* | Wählt automatisch **alle eigenen steuerbaren Einheiten desselben Typs** im aktuell sichtbaren Kamera-Ausschnitt aus (**ignoriert autonome Erzsammler**). |
| **Bewegungs- / Angriffsbefehl erteilen** | **Kurzes Tippen** auf begehbare Position (oder feindliche Einheit / Gebäude) | **Kurzer Linksklick** auf begehbare Position (oder feindliche Einheit / Gebäude) | **Strikte Kurz-Tipp-Regel:** Befehl wird **ausschließlich** ausgelöst, wenn der Zeiger kaum bewegt wurde (`< 8–10 px`) **und** kurz gehalten wurde (`< 250–300 ms`). Manueller Angriffsbefehl übersteuert die automatische Zielpriorität. |
| **Auswahl aufheben (Abwählen)** | Feste Schaltfläche **„Auswahl aufheben“** | Feste Schaltfläche **„Auswahl aufheben“** *(zusätzlich `ESC`-Taste)* | Antippen leerer Fläche hebt die Auswahl **nicht** auf (verhindert Frust auf kleinen Displays). Abwählen erfolgt bewusst über den festen Button. |
| **Basisbau & einheitliche Vorschau (V1.2B)** | Gebäude im Baumenü wählen, Position tippen & über **„Bauen“** bestätigen | Gebäude im Baumenü wählen, Position klicken & über **„Bauen“** (`Enter`) bestätigen | **Jedes** baubare Gebäude auf Erde und Mond zeigt vor der Bestätigung eine klare Raster-Vorschau (Grün = gültig, Rot = blockiert) inkl. Bauzonen- und Reichweiten-Indikatoren (Turm-Reichweite, Radar-Sicht/Einheitenradius, ³He-Adern, Raffinerie-Erzlinie `0/3`–`3/3`). **Schutzmauer (L-Winkel):** 1. Tippen = Startpunkt, 2. Tippen = Endpunkt für lückenlose Linie / L-Winkel inkl. Knick-Toggle (`H→V` / `V→H`, Taste `R`), Gesamtkosten (`40 M × gültige Segmente`) und gemeinsamer BFS-Durchgangsprüfung. |
| **Planetenwechsel (Erde ↔ Mond)** *(Mond-Ausbaustufe)* | Prominenter Toggle-Button oder Slider am Bildschirmrand | Toggle-Button / Slider *(optional Hotkey `TAB`)* | Sofortiger Wechsel zwischen Erdkarte und Mondkarte ohne Ladezeit. |
| **Truppentransporter (Buggy / Dropship / Orbital)** | Infanterie/Truppen wählen & kurz auf eigenen Transporter tippen (Einsteigen); Ausladen-Button im HUD + Zielpunkt tippen | Identisch per Linksklick | Klares Icon am Transporter zeigt aktuelle Belegung (z. B. `4/4`). |
| **Superwaffe Zielwahl (Patch 5/6 · V3.6)** | Superwaffe (ab HQ Stufe 3) wählen → im Gebäudemenü unter der Minimap **„Ziel wählen & Abfeuern“** antippen → kurzes Tippen auf globales Ziel | Identisch per kurzem Linksklick | Ziehen mit Finger oder linker Maustaste verschiebt die Karte weiterhin konfliktfrei; `ESC` oder „Abbrechen“ beendet den Zielmodus. |

---

## 2. Navigation, Wegfindung & Visuelle Fahrtweganzeige

### 2.1 Wegfindung nach Truppengattung
* **Bodentruppen (Infanterie, Gepanzerte & autonome Erzsammler):**
  * Berechnen ihren Weg automatisch über **Fog-of-War-bewusstes A*** auf dem Kartenraster (V1.2A): Noch nicht aufgeklärte gegnerische Gebäude werden erst bei Aufdeckung umfahren (automatisches Rerouting bei neu entdeckten Hindernissen).
  * Wird ein Bewegungsbefehl direkt auf ein unpassierbares Feld (Berg oder Gebäude) getippt, bleibt der Befehl aus und es erscheint ein klares **rotes Sperr-Feedback** (roter Impulsring + kurzer Hinweis-Toast).
* **Lufteinheiten (VTOL-Schwebefähig):**
  * Ignorieren Berge und Gebäude vollständig und fliegen auf **direkter Luftlinie** zum Zielpunkt.
  * Am Ziel angekommen **schweben alle Lufteinheiten stabil auf der Stelle** (kein automatisches Kreisen, das auf Mobilgeräten unübersichtlich wäre).
* **Formations-Spreizung:** Erhalten mehrere ausgewählte Einheiten gemeinsam einen Bewegungsbefehl, verteilen sich ihre Zielpunkte leicht versetzt um den angetippten Punkt, damit sich Einheiten nicht exakt übereinander stapeln.

### 2.2 Visuelle Fahrtweganzeige (Pflichtfeature)
* Für **jede ausgewählte steuerbare Einheit**, die sich in Bewegung befindet, wird der berechnete **Fahrtweg als gestrichelte Linie in der jeweiligen Teamfarbe** direkt auf der Karte gezeichnet (vom aktuellen Standort über alle Wegpunkte bis zum Ziel).
* Am Zielpunkt erscheint beim kurzen Tippen ein kurz aufleuchtender **animierter Zielring** (in Teamfarbe bei gültigem Ziel, in Signal-Rot bei blockiertem Feld).

---

## 3. UI-Elemente, HUD & Orientierung

### 3.1 Feste HUD-Bereiche (Mobile- & Desktop-Layout)
1. **Obere Leiste (Strategie & Status):**
   * **Planeten-Umschalter (Erde ↔ Mond)** *(sobald Mond aktiv)* inklusive **Alert-System** (blinkendes Warnsymbol bei Angriff oder Transport-Ankunft auf dem anderen Himmelskörper).
   * **Ressourcen-Anzeige (V2.1):**
     * **`Fe` & `³He` (getrennt pro Planet):** Einheitliche Bezeichnung **`Fe`** (statt Metall) im gesamten UI, in Tooltips, Baukarten, Rekrutierungsbuttons, Popups (`+Fe`) und Abschlussstatistik plus kompakte Vorschau-Pill für den jeweils anderen Planeten.
     * **Energie in `MW` (lokal pro Planet):** Anzeige inkl. physikalischer Einheit **`MW`** (z. B. `120 / 95 MW (+25 MW)`), aktiver Turm-Feuerspitzen (`Turm+5 MW`), temporärer Energie-Kondensator-Schübe (`⚡+40 MW/30s`) und Mangel-Warnbadge bei `< 0 MW`.
   * **Minimap-Schnellsprung-Buttons & Team-Menü (V2.1):**
     * Im reinen `1v1` (und beim Solo-Spieler im `1v2` ohne Verbündeten): **`HQ`**, **`Zentrum`** und **`Gegner`**.
     * Bei vorhandenem Verbündeten (`2v2` / `2v1`): **`HQ`**, **`Team`** (ersetzt `Zentrum`, kein doppelter Topbar-Button; öffnet Team-Logistik für `200`/`500 Fe`, `50`/`100 ³He`, `+40 MW` Kondensator) und **`Verb. HQ`** (ersetzt `Gegner`, fokussiert das verbündete HQ inkl. Planetenwechsel; fällt ohne verbündetes HQ auf `Zentrum` zurück).
   * **Karten-Werkzeuge & Status (V3.6):** Raster ein-/ausblenden, Zoom-Steuerung, **Vollbild-Toggle & PWA-Unterstützung**, **3D-Orbit-Ansicht**, **eigene Match-Punktzahl (`PKT`)**, **globaler 30-Sekunden-Countdown gegnerischer Superwaffen** (klickbar zum Kamerasprung) sowie **Off-Screen-Gefechtsalarm** mit Sprungbutton.
2. **Interaktive, einklappbare Minimap & Rekrutierungs-Dock (oben rechts – V3.6):**
   * Über eine touch-freundliche **Ein-/Ausklapp-Schaltfläche** direkt im Minimap-Kopf lässt sich die Minimap im aktiven Match jederzeit einklappen, um mehr Spielfläche und Platz für das darunterliegende Gebäudemenü freizugeben. Aktive Alarm-/Angriffs- und Superwaffen-Hinweise bleiben sowohl über die HUD-Warnleisten als auch über das pulsierende Alarm-Badge am eingeklappten Minimap-Kopf sichtbar.
   * Im ausgeklappten Zustand zeigt sie das gesamte Schlachtfeld mit Fog-of-War, Bergen, 3-Stufen-Erzquellen, Sperrzone, Bauzonen (`$41 \times 41$` & `$12 \times 12$`), eigenen Gebäuden/Einheiten, aufgeklärten Gegnern und dem weißen Rahmen des aktuellen Kamera-Ausschnitts.
   * Direkt unter der Minimap sitzen das kompakte **Einheiten-Rekrutierungs-Panel** (mit Top-Down-Einheiten-Icons in Teamfarbe) sowie das separate **Produktions-Warteschlangen-Band** (`max. 6`, Klick bricht ab mit `100 %` `Fe`-Erstattung).
3. **Untere Aktionsleiste (Auswahl, Kontextaktionen & Abwahl):**
   * **Bei ausgewählten Einheiten:** Name, Anzahl, HP/Status, Konter-Kurzinfo, Transporter-/Mond-Außenposten-Aktionen sowie beim **Orbital-Transporter** auf der Erde **`Fe laden (500 Fe)` ↔ `Fe entladen (500 Fe)`** (bucht `500 Fe` zurück auf `feEarth`, solange gelandet auf der Erde) und **`Auto-³He-Transport: AN / AUS`**.
   * **Bei ausgewählten Gebäuden:** Turm-Feuerstatus (`+5 MW` im Feuer / `-50 %` Feuerrate bei Energiemangel), bei der **`Fe`-Raffinerie** der Umschalt-Button **`Auto-Respawn: AN / AUS`** (`100 Fe`) sowie bei allen abreißbaren Gebäuden der Button **`Abreißen (+50 % Fe)`** (`$3\text{ s}$` Abbruch-Schutz).
   * **Links unten:** Feste Touch-Schaltflächen **„Lasso“** (gedrückt halten) und **„Auswahl aufheben“** (`ESC`).
4. **Baumenü (ausklappbar & frei verschiebbar – V2.1):**
   * Daumenfreundlicher Toggle, **Drag-Handle**, Radar-Zähler (`x/3` auf Erde, **`x/1` auf Mond**), `Fe`-Kosten & `MW`-Energieangaben sowie Karten mit **`44×44 px` Top-Down-Gebäudegrafiken in aktueller Spielerfarbe**.
   * Blendet im Bau-Modus automatisch Bauraster, gültige Bauzonen, Reichweiten-Indikatoren und die Bestätigungsleiste (`Knick: H→V / V→H` & `Start neu` bei Mauern) ein.

### 3.2 Kamera-Schnellsprünge
* Kurzwahl-Buttons (z. B. **HQ**, **Außenposten / Zentrum**, **Alert-Punkt**) ersparen langes Scrollen über die `$200 \times 150$`-Karte auf kleinen Smartphone-Bildschirmen.