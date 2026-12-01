# Projektregeln: Moon in Conflict

## 1. Verbindliche Spezifikationen (`docs/`)
- Alle Markdown-Dateien im Ordner `docs/` (`01` bis `07`) sind verbindlich.
- Erfinde keine eigenen Einheitenwerte, Gebäudekosten, Kartenmaße oder Spielregeln.
- Extrahiere die JSON-Konfigurationsblöcke aus `docs/` in eigene Dateien unter `src/config/` (`units.json`, `buildings.json`, `map_economy.json`), statt Zahlen fest im Code zu verdrahten.

## 2. Architektur & Code-Qualität
- Halte Code-Dateien strikt modular und übersichtlich (maximal ca. 300–400 Zeilen pro Datei; trenne Rendering, Kamera, Steuerung, Pathfinding, Wirtschaft und Kampf in eigene Module).
- Achte auf Smartphone-Performance bei der 200×150-Karte (30.000 Felder): Nutze Min-Heap A* mit TypedArrays sowie Frame-Budgetierung / Gruppen-Pathfinding und lade die 3D-Orbit-Ansicht (Three.js) nur On-Demand.

## 3. Wichtige Kernvorgaben
- **Perspektive & Grafik:** Strikte 90°-Top-Down-Draufsicht (Clean Tactical Sci-Fi mit dunkler Basis, Warnstreifen und den 4 Teamfarben-Presets).
- **Steuerung:** Karte per gedrückt gehaltenem Finger oder linker Maustaste *immer* verschiebbar (auch bei ausgewählter Einheit). Bewegungsbefehle nur bei kurzem Tippen/Klicken (`< 8–10 px` Bewegung und `< 300 ms` Dauer).
- **Karte & Zonen:** `200×150` Felder, `41×41` HQ-Bauzone (HQs `30` Felder vom Kartenrand entfernt), nicht-überlappende achsenparallele Bau- und Sperrzonen (nur Kante an Kante).

## 4. Arbeitsweise
- Arbeite strikt schrittweise nach den 4 Meilensteinen aus `docs/07_Technik_Multiplayer_und_Roadmap_V0_1.md` und setze immer nur den aktuell angeforderten Meilenstein um.