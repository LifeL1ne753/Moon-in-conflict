# Moon in Conflict – 04: Anforderungen an Bedienung & Steuerung (V0_1)

> **Dokumenten-Status:** Vollständig abgeglichene Fassung `V0_1` (Mobile-First- & PC-Spezifikation inklusive Radar-Außenposten-Vorschau, autonomem Erzsammler, Raffinerie-Toggle, Gebäude-Abriss und 2-Stufen-Fog-of-War)
> **Leitprinzip:** Die Steuerung ist vorrangig für **Touchscreens (Smartphone & Tablet)** optimiert, funktioniert aber nahtlos mit **Maus & Tastatur am PC**. Versehentliche Bewegungsbefehle beim Verschieben der Karte oder versehentliches Abwählen von Truppen müssen durch klare Eingaberegeln ausgeschlossen sein.

---

## 1. Verbindliche Eingabe-Matrix (Touch & PC)

| Aktion | Touch (Smartphone / Tablet) | Maus & Tastatur (PC) | Verbindliche Verhaltensregel |
| :--- | :--- | :--- | :--- |
| **Karte verschieben (Pan)** | Finger gedrückt halten & ziehen | **Rechte oder mittlere Maustaste** gedrückt halten & ziehen *(alternativ `WASD` / Pfeiltasten)* | Muss **immer** funktionieren – **sowohl ohne ausgewählte Einheit als auch bei aktiv ausgewählten Einheiten**. Darf niemals einen Bewegungsbefehl auslösen. |
| **Gruppenauswahl (Rahmen / Lasso – Patch 1A)** | **Lasso-Button** im unteren HUD gedrückt halten & mit zweitem Finger Einheiten frei einkreisen | **Linke Maustaste** gedrückt halten (`>= 10 px`) & rechteckigen Auswahlrahmen aufziehen | Wählt alle eigenen steuerbaren Einheiten im Rahmen bzw. Lasso-Polygon aus (**ignoriert autonome Erzsammler**). Auf Touch sperrt gedrücktes „Lasso“ temporär das Verschieben. |
| **Zoomen** | Zwei-Finger-Pinch oder `+`/`−`-Buttons | Mausrad oder `+`/`−`-Buttons | Stufenloser Zoom über die 2D-Karte; *(in der Mond-Ausbaustufe beim maximalen Herauszoomen Übergang in die 3D-Orbit-Ansicht)*. |
| **Einzelne Einheit auswählen** | **1× kurzes Tippen** auf eigene Einheit | **1× kurzer Linksklick** auf eigene Einheit | Markiert die Einheit mit Auswahlring in Teamfarbe und öffnet Detailinfos in der unteren Leiste. Großzügige Touch-Hitbox (`+14–18 px` skaliert zum Zoom). **Sonderregel Erzsammler:** Antippen zeigt nur Status-Infos (HP, Ladung, Zielquelle), erteilt aber **keine** Bewegungs-/Angriffsbefehle. |
| **Alle sichtbaren Einheiten desselben Typs auswählen** | **2× schnelles Tippen (Doppeltipp)** auf eine Einheit (`< 380 ms`) | **Doppelklick (links)** auf eine Einheit *(alternativ Button „Alle sichtbaren dieses Typs“)* | Wählt automatisch **alle eigenen steuerbaren Einheiten desselben Typs** im aktuell sichtbaren Kamera-Ausschnitt aus (**ignoriert autonome Erzsammler**). |
| **Bewegungs- / Angriffsbefehl erteilen** | **Kurzes Tippen** auf begehbare Position (oder feindliche Einheit / Gebäude) | **Kurzer Linksklick** auf begehbare Position (oder feindliche Einheit / Gebäude) | **Strikte Kurz-Tipp-Regel:** Befehl wird **ausschließlich** ausgelöst, wenn der Zeiger kaum bewegt wurde (`< 8–10 px`) **und** kurz gehalten wurde (`< 250–300 ms`). Manueller Angriffsbefehl übersteuert die automatische Zielpriorität. |
| **Auswahl aufheben (Abwählen)** | Feste Schaltfläche **„Auswahl aufheben“** | Feste Schaltfläche **„Auswahl aufheben“** *(zusätzlich `ESC`-Taste)* | Antippen leerer Fläche hebt die Auswahl **nicht** auf (verhindert Frust auf kleinen Displays). Abwählen erfolgt bewusst über den festen Button. |
| **Basisbau (HQ-Zone, Radar-Außenposten & Mauern)** | Gebäude im Baumenü wählen & auf gültiges Feld tippen | Gebäude im Baumenü wählen & auf gültiges Feld klicken | Aktiviert automatisch das Bauraster sowie alle Bau- (`$41 \times 41$`, `$12 \times 12$`) und Sperrzonen (`$20 \times 20$`). **Radar-Außenposten:** Zeigt beim Platzieren außerhalb der HQ-Bauzone den kompletten `$12 \times 12$`-Rahmen (erlaubt Raffinerie, Mauer & Türme). **Metall-Raffinerie:** Zeigt eine Vorschau-Linie zur nächsten gültigen Erzquelle im `$35$`-Felder-Radius inkl. Belegungsanzeige **`0/3` bis `3/3`** (`frei` / `belegt` / `Umleitung` / `voll`). **Schutzmauer:** Prüft live per BFS die Durchgangspflicht (`>= 1` Feld frei). |
| **Planetenwechsel (Erde ↔ Mond)** *(Mond-Ausbaustufe)* | Prominenter Toggle-Button oder Slider am Bildschirmrand | Toggle-Button / Slider *(optional Hotkey `TAB`)* | Sofortiger Wechsel zwischen Erdkarte und Mondkarte ohne Ladezeit. |
| **Truppentransporter (Buggy / Dropship / Orbital)** | Infanterie/Truppen wählen & kurz auf eigenen Transporter tippen (Einsteigen); Ausladen-Button im HUD + Zielpunkt tippen | Identisch per Linksklick | Klares Icon am Transporter zeigt aktuelle Belegung (z. B. `4/4`). |

---

## 2. Navigation, Wegfindung & Visuelle Fahrtweganzeige

### 2.1 Wegfindung nach Truppengattung
* **Bodentruppen (Infanterie, Gepanzerte & autonome Erzsammler):**
  * Berechnen ihren Weg automatisch über den **A*-Algorithmus** auf dem Kartenraster um unpassierbare Berge und Gebäude herum.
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
   * **Ressourcen-Anzeige:**
     * **Metall (global):** Aktueller Bestand (Erde & Mond gemeinsam).
     * **Energie (lokal pro Planet):** Aktuelle Energiebilanz des **gerade betrachteten Planeten** inkl. aktiver Turm-Feuerspitzen (`⚡+5` pro feuerndem Turm) und `-50%`-Warnbadge bei Energiemangel (`< 0`).
     * **Helium-3 ($^3\text{He}$)** *(Mond-Ausbaustufe)* inkl. Status des Fusionsreaktor-Boosts.
   * **Karten-Werkzeuge:** Raster ein-/ausblenden, Zoom-Steuerung *(und 3D-Orbit-Ansicht in der Mond-Ausbaustufe)*.
2. **Interaktive Minimap (oben rechts):**
   * Zeigt das gesamte `$200 \times 150$`-Schlachtfeld mit Fog-of-War, Bergen, 3-Stufen-Erzquellen, Sperrzone, Bauzonen (`$41 \times 41$` & `$12 \times 12$`), eigenen Gebäuden/Einheiten, aufgeklärten Gegnern und dem weißen Rahmen des aktuellen Kamera-Ausschnitts.
   * Tippen oder Ziehen auf der Minimap springt sofort zur entsprechenden Kartenposition.
3. **Untere Aktionsleiste (Auswahl, Warteschlangen-Band, Gebäude-Aktionen & Abwahl):**
   * **Separates Warteschlangen-Band (Patch 1A):** Direkt über den fest positionierten Rekrutierungsbuttons erscheint bei Produktionsgebäuden die Warteschlange (`max. 6`, Klick bricht ab mit `100 %` Erstattung), sodass Buttons nicht verrutschen.
   * **Bei ausgewählten Einheiten:** Name, Anzahl, HP/Status, Konter-Kurzinfo, Transporter-/Mond-Außenposten-Aktionen (deaktiviert, sobald max. `1` Mond-Außenposten aktiv/entfaltend ist) sowie Schnell-Button **„Alle sichtbaren dieses Typs“**.
   * **Bei ausgewählten Gebäuden:** Produktions-Buttons, Turm-Feuerstatus (`+5 E` im Feuer / `-50 %` bei Energiemangel), bei der **Metall-Raffinerie** der Umschalt-Button **`Auto-Respawn: AN / AUS`** sowie bei allen abreißbaren Gebäuden der Button **`Abreißen (+50 % Metall)`** (`$3\text{ s}$` Abbruch-Schutz).
   * **Ganz rechts:** Die **feste, deutlich hervorgehobene Schaltfläche „Auswahl aufheben“** (aktiv, sobald mindestens eine Einheit oder ein Gebäude ausgewählt ist).
4. **Baumenü (ausklappbar – Patch 1A/1B):**
   * Daumenfreundlicher Toggle und Karten mit **`44×44 px` Top-Down-Gebäudegrafiken in aktueller Spielerfarbe** inkl. Kosten-, Energie-, Bauzeit- und Rastergrößen-Anzeige (inkl. `Schutzmauer`).
   * Blendet im Bau-Modus automatisch das Bauraster, alle eigenen/fremden Bauzonen und die Zentrums-Sperrzone ein.

### 3.2 Kamera-Schnellsprünge
* Kurzwahl-Buttons (z. B. **HQ**, **Außenposten / Zentrum**, **Alert-Punkt**) ersparen langes Scrollen über die `$200 \times 150$`-Karte auf kleinen Smartphone-Bildschirmen.