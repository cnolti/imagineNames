# imgineNames

KI-gestützter Firmennamen-Generator mit Gemini API.

## Features

- **Echtzeit-Generierung**: Namen werden kontinuierlich via WebSocket generiert
- **Swipe-Interface**: Tinder-ähnliche UI zum schnellen Bewerten (links = nein, rechts = merken)
- **Lernender Algorithmus**: Berücksichtigt abgelehnte und favorisierte Namen für bessere Vorschläge
- **Markenrecherche**: Automatische Suche nach existierenden GmbHs und Marken (DPMA/EUIPO)
- **Domain-Check**: Prüft Verfügbarkeit von .de/.com Domains
- **Custom Prompts**: Eigene Anweisungen und Kontext für die Generierung
- **Token-Tracking**: Übersicht über API-Verbrauch

## Voraussetzungen

- Node.js 18+
- Gemini API Key

## Installation

```bash
# Abhängigkeiten installieren
npm install

# Umgebungsvariablen konfigurieren
cp .env.example .env
# .env bearbeiten und GEMINI_API_KEY eintragen
```

## Starten

```bash
# Entwicklung (mit Hot-Reload)
npm run dev

# Produktion
npm run build
npm start
```

Server läuft auf http://localhost:3000

## Tastatursteuerung

| Taste | Aktion |
|-------|--------|
| `←` | Name ablehnen |
| `→` | Name merken |
| `↑↓` | In Liste navigieren |
| `Enter` | Zu Favoriten hinzufügen |
| `Backspace` | Aus Liste entfernen |
| `Ctrl+Z` | Letzte Aktion rückgängig |

## Projektstruktur

```
├── server/
│   ├── index.ts        # Express + WebSocket Server
│   ├── gemini.ts       # Gemini API Integration
│   ├── generator.ts    # Namens-Generierungs-Logik
│   ├── research.ts     # Markenrecherche
│   ├── domainCheck.ts  # Domain-Verfügbarkeitsprüfung
│   └── database.ts     # SQLite Datenbank
├── public/
│   ├── index.html      # Haupt-UI
│   ├── app.js          # Frontend-Logik
│   ├── style.css       # Styling
│   └── c64.*           # Easter Egg
└── data/
    └── imgine.db       # SQLite Datenbank (wird automatisch erstellt)
```

## API Endpoints

### Sessions
- `POST /api/sessions` - Neue Session erstellen
- `GET /api/sessions/:id` - Session abrufen
- `PATCH /api/sessions/:id` - Keywords/Prompt aktualisieren

### Favoriten
- `GET /api/sessions/:id/favorites` - Favoriten abrufen
- `POST /api/sessions/:id/favorites` - Favorit hinzufügen
- `DELETE /api/favorites/:id` - Favorit löschen

### Recherche
- `POST /api/favorites/:id/research` - Markenrecherche starten
- `GET /api/favorites/:id/research` - Recherche-Status abrufen
- `GET /api/favorites/:id/domain-check` - Domain-Check Status

### WebSocket Events
- `join_session` - Session beitreten
- `start_generation` - Generierung starten
- `pause_generation` / `resume_generation` - Pausieren/Fortsetzen
- `respond_direction` - Auf Richtungsvorschlag antworten

## Lizenz

MIT
