# Moon in Conflict – 04: Anforderungen an Bedienung & Steuerung (V0_1)

> **Dokumenten-Status:** Vollständig abgeglichene Fassung `V0_1` (Mobile-First- & PC-Spezifikation inklusive Radar-Außenposten-Vorschau, autonomem Erzsammler, Raffinerie-Toggle, Gebäude-Abriss und 2-Stufen-Fog-of-War)
> **Leitprinzip:** Die Steuerung ist vorrangig für **Touchscreens (Smartphone & Tablet)** optimiert, funktioniert aber nahtlos mit **Maus & Tastatur am PC**. Versehentliche Bewegungsbefehle beim Verschieben der Karte oder versehentliches Abwählen von Truppen müssen durch klare Eingaberegeln ausgeschlossen sein.

---

## 1. Verbindliche Eingabe-Matrix (Touch & PC)

| Aktion | Touch (Smartphone / Tablet) | Maus & Tastatur (PC) | Verbindliche Verhaltensregel |
| :--- | :--- | :--- | :--- |
| **Karte verschieben (Pan)** | Finger gedrückt halten & ziehen | **Linke Maustaste** gedrückt halten & ziehen *(alternativ `WASD` / Pfeiltasten)* | Muss **immer** funktionieren – **sowohl ohne ausgewählte Einheit als auch bei aktiv ausgewählten Einheiten**. Darf niemals einen Bewegungsbefehl auslösen. |
| **Zoomen** | Zwei-Finger-Pinch oder `+`/`−`-Buttons | Mausrad oder `+`/`−`-Buttons | Stufenloser Zoom über die 2D-Karte; *(in der Mond-Ausbaustufe beim maximalen Herauszoomen Übergang in die 3D-Orbit-Ansicht)*. |
| **Einzelne Einheit auswählen** | **1× kurzes Tippen** auf eigene Einheit | **1× kurzer Linksklick** auf eigene Einheit | Markiert die Einheit mit Auswahlring in Teamfarbe und öffnet Detailinfos in der unteren Leiste. Großzügige Touch-Hitbox (`+14–18 px` skaliert zum Zoom). **Sonderregel Erzsammler:** Antippen zeigt nur Status-Infos (HP, Ladung, Zielquelle), erteilt aber **keine** Bewegungs-/Angriffsbefehle. |
| **Alle sichtbaren Einheiten desselben Typs auswählen** | **2× schnelles Tippen (Doppeltipp)** auf eine Einheit (`< 380 ms`) | **Doppelklick (links)** auf eine Einheit *(alternativ Button „Alle sichtbaren dieses Typs“)* | Wählt automatisch **alle eigenen steuerbaren Einheiten desselben Typs** im aktuell sichtbaren Kamera-Ausschnitt aus (**ignoriert autonome Erzsammler**). |
| **Bewegungs- / Angriffsbefehl erteilen** | **Kurzes Tippen** auf begehbare Position (oder feindliche Einheit / Gebäude) | **Kurzer Linksklick** auf begehbare Position (oder feindliche Einheit / Gebäude) | **Strikte Kurz-Tipp-Regel:** Befehl wird **ausschließlich** ausgelöst, wenn der Zeiger kaum bewegt wurde (`< 8–10 px`) **und** kurz gehalten wurde (`< 250–300 ms`). Gedrückthalten verschiebt stattdessen nur die Karte! Manueller Angriffsbefehl übersteuert die automatische Zielpriorität. |
| **Auswahl aufheben (Abwählen)** | Feste Schaltfläche **„Auswahl aufheben“** | Feste Schaltfläche **„Auswahl aufheben“** *(zusätzlich `ESC`-Taste)* | Antippen leerer Fläche hebt die Auswahl **nicht** auf (verhindert Frust auf kleinen Displays). Abwählen erfolgt bewusst über den festen Button. |
| **Basisbau (HQ-Zone & Radar-Außenposten)** | Gebäude im Baumenü wählen & auf gültiges Feld tippen | Gebäude im Baumenü wählen & auf gültiges Feld klicken | Aktiviert automatisch das Bauraster sowie alle Bau- (`$41 \times 41$`, `$12 \times 12$`) und Sperrzonen (`$20 \times 20$`). **Radar-Außenposten:** Zeigt beim Platzieren außerhalb der HQ-Bauzone direkt den kompletten `$12 \times 12$`-Rahmen als Vorschau – **grün** (gültig, Kante an Kante erlaubt, eigene Einheit `$\le 12$` Felder entfernt) oder **rot** (Überschneidung mit Bau-/Sperrzone oder keine Einheit in Reichweite). **Metall-Raffinerie:** Zeigt eine dünne Vorschau-Linie zur nächsten Erzquelle im `$35$`-Felder-Radius inkl. Belegungshinweis (`0/1 frei` oder `1/1 belegt`). |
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
     * **Energie (lokal pro Planet):** Aktuelle Energiebilanz des **gerade betrachteten Planeten** (Warnfarbe bei Energiemangel `< 0`).
     * **Helium-3 ($^3\text{He}$)** *(Mond-Ausbaustufe)* inkl. Status des Fusionsreaktor-Boosts.
   * **Karten-Werkzeuge:** Raster ein-/ausblenden, Zoom-Steuerung *(und 3D-Orbit-Ansicht in der Mond-Ausbaustufe)*.
2. **Interaktive Minimap (oben rechts):**
   * Zeigt das gesamte `$200 \times 150$`-Schlachtfeld mit 2-Stufen-Fog-of-War, Bergen, 3-Stufen-Erzquellen, Sperrzone, Bauzonen (`$41 \times 41$` & `$12 \times 12$`), eigenen Gebäuden/Einheiten, aufgeklärten Gegnern und dem weißen Rahmen des aktuellen Kamera-Ausschnitts.
   * Tippen oder Ziehen auf der Minimap springt sofort zur entsprechenden Kartenposition.
3. **Untere Aktionsleiste (Auswahl, Gebäude-Aktionen & Abwahl):**
   * **Bei ausgewählten Einheiten:** Name, Anzahl, HP/Status, Konter-Kurzinfo sowie Schnell-Button **„Alle sichtbaren dieses Typs“**.
   * **Bei ausgewählten Gebäuden:** Produktions-Buttons (bei Kaserne/Fabrik/Flugfeld/Raumhafen), bei der **Metall-Raffinerie** der gut sichtbare Umschalt-Button **`Auto-Respawn: AN / AUS`** für den Erzsammler sowie bei allen Gebäuden außer dem HQ der Button **`Abreißen (+50 % Metall)`** (mit `$3\text{ s}$` Bestätigung/Abbruch-Schutz gegen Fehltipps).
   * **Ganz rechts:** Die **feste, deutlich hervorgehobene Schaltfläche „Auswahl aufheben“** (aktiv, sobald mindestens eine Einheit oder ein Gebäude ausgewählt ist).
4. **Baumenü (ausklappbar):**
   * Große, daumenfreundliche Schaltflächen für alle freigeschalteten Gebäude inklusive Kosten-, Energie- und Rastergrößen-Anzeige.
   * Blendet im Bau-Modus automatisch das Bauraster, alle eigenen/fremden Bauzonen und die Zentrums-Sperrzone ein.

### 3.2 Kamera-Schnellsprünge
* Kurzwahl-Buttons (z. B. **HQ**, **Außenposten / Zentrum**, **Alert-Punkt**) ersparen langes Scrollen über die `$200 \times 150$`-Karte auf kleinen Smartphone-Bildschirmen.