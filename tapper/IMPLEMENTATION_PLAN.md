# Webbasierter C64-Emulator für Tapper - Implementierungsplan

## Projektübersicht

Erstellung einer Webseite, die das C64-Spiel "Tapper" (1984) im Browser spielbar macht.

**Technologie:** EmulatorJS mit VICE-Core (vice_x64sc)
- Website: https://emulatorjs.org
- Dokumentation: https://emulatorjs.org/docs/

## Vorhandene Spieldateien

| Datei | Format | Beschreibung |
|-------|--------|--------------|
| `Tapper_(ECS)_6HDG.d64` | Disk Image | ECS Version mit Trainern |
| `Tapper_(ECS)_Re-Imagined.prg` | Programm | Moderne Neuinterpretation |
| `Tapper_(REM).d64` | Disk Image | Remember Crack - PAL, 2 Trainer (EMPFOHLEN) |
| `Tapper_(RSK).d64` | Disk Image | RSK Version 2025 |
| `Tapper_(TDT).t64` | Tape Archive | TDT Tape Version |
| `Tapper.sid` | SID Musik | Spielmusik |

**Spielinfo (aus Tapper_(REM)_Version.txt):**
- Steuerung: Joystick Port 2
- System: PAL (+NTSC)
- Spieler: 1-2

---

## Ziel-Dateistruktur

```
tapper/
├── index.html              # Hauptseite
├── css/
│   └── style.css           # C64-Retro-Design
├── js/
│   └── app.js              # EmulatorJS-Integration
└── roms/                   # Spieldateien
    ├── Tapper_(REM).d64
    ├── Tapper_(ECS)_6HDG.d64
    ├── Tapper_(ECS)_Re-Imagined.prg
    ├── Tapper_(RSK).d64
    ├── Tapper_(TDT).t64
    └── Tapper.sid
```

---

## Implementierungsschritte

### Schritt 1: Verzeichnisstruktur erstellen

```bash
cd /Users/christophnoltensmeier/Downloads/tapper
mkdir -p css js roms
mv *.d64 *.prg *.t64 *.sid roms/
```

### Schritt 2: index.html erstellen

```html
<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Tapper (1984) - C64 Emulator</title>
  <link rel="stylesheet" href="css/style.css">
</head>
<body>
  <div class="container">
    <header>
      <h1>TAPPER</h1>
      <p class="subtitle">Bally Midway/SEGA (1984) - Commodore 64</p>
    </header>

    <main>
      <!-- Versionsauswahl -->
      <section class="game-selector">
        <label for="version-select">Version wählen:</label>
        <select id="version-select">
          <option value="">-- Bitte wählen --</option>
        </select>
        <p id="version-info" class="info-text"></p>
      </section>

      <!-- Emulator -->
      <section class="emulator-wrapper">
        <div id="game"></div>
      </section>

      <!-- Steuerung -->
      <section class="controls">
        <h2>Steuerung</h2>
        <table>
          <tr>
            <td>Bewegung</td>
            <td>Pfeiltasten oder WASD</td>
          </tr>
          <tr>
            <td>Bier servieren</td>
            <td>Leertaste</td>
          </tr>
          <tr>
            <td>Start/Menü</td>
            <td>Enter</td>
          </tr>
        </table>
      </section>
    </main>

    <footer>
      <p>Emulation: <a href="https://emulatorjs.org" target="_blank">EmulatorJS</a> + VICE</p>
    </footer>
  </div>

  <script src="js/app.js"></script>
</body>
</html>
```

### Schritt 3: js/app.js erstellen

```javascript
// Tapper Versionen Konfiguration
const TAPPER_VERSIONS = [
  {
    id: 'rem',
    name: 'Tapper (Remember) - Empfohlen',
    file: 'roms/Tapper_(REM).d64',
    description: 'Remember Crack - PAL, 2 Trainer, mit Ladebild'
  },
  {
    id: 'ecs-6hdg',
    name: 'Tapper (ECS) 6HDG',
    file: 'roms/Tapper_(ECS)_6HDG.d64',
    description: 'ECS Release mit Trainer-Optionen'
  },
  {
    id: 'ecs-reimagined',
    name: 'Tapper Re-Imagined',
    file: 'roms/Tapper_(ECS)_Re-Imagined.prg',
    description: 'Moderne Neuinterpretation (2019)'
  },
  {
    id: 'rsk',
    name: 'Tapper (RSK)',
    file: 'roms/Tapper_(RSK).d64',
    description: 'RSK Version (2025)'
  },
  {
    id: 'tdt',
    name: 'Tapper (TDT Tape)',
    file: 'roms/Tapper_(TDT).t64',
    description: 'Tape-Archiv Version (1997)'
  }
];

// Emulator initialisieren
function initEmulator(romFile) {
  const gameDiv = document.getElementById('game');

  // Container leeren
  gameDiv.innerHTML = '';

  // EmulatorJS Konfiguration
  window.EJS_player = '#game';
  window.EJS_core = 'vice_x64sc';
  window.EJS_gameUrl = romFile;
  window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
  window.EJS_gameName = 'Tapper';
  window.EJS_color = '#1a1a2e';
  window.EJS_startOnLoaded = true;
  window.EJS_volume = 0.7;

  // Keyboard Mapping für Joystick Port 2
  window.EJS_defaultControls = {
    0: {
      0: { value: 'w', value2: 'ArrowUp' },      // Hoch
      1: { value: 's', value2: 'ArrowDown' },    // Runter
      2: { value: 'a', value2: 'ArrowLeft' },    // Links
      3: { value: 'd', value2: 'ArrowRight' },   // Rechts
      4: { value: ' ', value2: 'x' },            // Feuer
      8: { value: 'Enter' }                       // Start
    }
  };

  // Loader Script einfügen
  const existingScript = document.querySelector('script[src*="emulatorjs"]');
  if (existingScript) {
    existingScript.remove();
  }

  const script = document.createElement('script');
  script.src = 'https://cdn.emulatorjs.org/stable/data/loader.js';
  document.body.appendChild(script);
}

// Dropdown mit Versionen füllen
function populateVersionSelect() {
  const select = document.getElementById('version-select');

  TAPPER_VERSIONS.forEach(version => {
    const option = document.createElement('option');
    option.value = version.id;
    option.textContent = version.name;
    select.appendChild(option);
  });
}

// Event: Version ausgewählt
function onVersionChange(event) {
  const selectedId = event.target.value;
  const version = TAPPER_VERSIONS.find(v => v.id === selectedId);

  const infoElement = document.getElementById('version-info');

  if (version) {
    infoElement.textContent = version.description;
    initEmulator(version.file);
  } else {
    infoElement.textContent = '';
  }
}

// Initialisierung
document.addEventListener('DOMContentLoaded', () => {
  populateVersionSelect();
  document.getElementById('version-select').addEventListener('change', onVersionChange);
});
```

### Schritt 4: css/style.css erstellen

```css
/* C64-inspiriertes Farbschema */
:root {
  --c64-blue: #4040e0;
  --c64-light-blue: #7070ff;
  --c64-dark: #1a1a2e;
  --c64-text: #a0a0ff;
  --c64-border: #5050a0;
}

* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: 'Courier New', 'Lucida Console', monospace;
  background-color: var(--c64-dark);
  color: var(--c64-text);
  min-height: 100vh;
  line-height: 1.6;
}

.container {
  max-width: 900px;
  margin: 0 auto;
  padding: 20px;
}

/* Header */
header {
  text-align: center;
  padding: 20px;
  border: 3px solid var(--c64-blue);
  margin-bottom: 20px;
  background: linear-gradient(180deg, rgba(64,64,224,0.2) 0%, transparent 100%);
}

header h1 {
  font-size: 3rem;
  color: var(--c64-light-blue);
  text-shadow: 3px 3px 0 var(--c64-dark);
  letter-spacing: 8px;
  margin-bottom: 10px;
}

.subtitle {
  color: var(--c64-text);
  font-size: 0.9rem;
}

/* Versionsauswahl */
.game-selector {
  margin-bottom: 20px;
  padding: 15px;
  background: rgba(64,64,224,0.1);
  border: 1px solid var(--c64-border);
  border-radius: 4px;
}

.game-selector label {
  display: block;
  margin-bottom: 8px;
  color: var(--c64-light-blue);
}

#version-select {
  width: 100%;
  padding: 12px;
  font-size: 16px;
  font-family: inherit;
  background: var(--c64-blue);
  color: white;
  border: 2px solid var(--c64-light-blue);
  border-radius: 4px;
  cursor: pointer;
}

#version-select:hover {
  background: var(--c64-light-blue);
}

.info-text {
  margin-top: 10px;
  font-size: 0.85rem;
  color: var(--c64-text);
  opacity: 0.8;
}

/* Emulator */
.emulator-wrapper {
  display: flex;
  justify-content: center;
  margin-bottom: 20px;
}

#game {
  width: 640px;
  height: 480px;
  max-width: 100%;
  border: 4px solid var(--c64-blue);
  box-shadow: 0 0 30px rgba(64,64,224,0.4);
  background: #000;
}

/* Steuerung */
.controls {
  padding: 15px;
  background: rgba(64,64,224,0.1);
  border: 1px solid var(--c64-border);
  border-radius: 4px;
}

.controls h2 {
  color: var(--c64-light-blue);
  margin-bottom: 15px;
  font-size: 1.2rem;
}

.controls table {
  width: 100%;
  border-collapse: collapse;
}

.controls td {
  padding: 10px;
  border-bottom: 1px solid var(--c64-border);
}

.controls td:first-child {
  color: var(--c64-light-blue);
  width: 40%;
}

/* Footer */
footer {
  text-align: center;
  padding: 20px;
  margin-top: 20px;
  font-size: 0.8rem;
  opacity: 0.7;
}

footer a {
  color: var(--c64-light-blue);
}

/* Responsive Design */
@media (max-width: 700px) {
  .container {
    padding: 10px;
  }

  header h1 {
    font-size: 2rem;
    letter-spacing: 4px;
  }

  #game {
    width: 100%;
    height: auto;
    aspect-ratio: 4/3;
  }
}
```

---

## Verifikation / Testen

### Lokalen Server starten

EmulatorJS benötigt einen HTTP-Server (funktioniert nicht mit file://).

**Option 1: Python**
```bash
cd /Users/christophnoltensmeier/Downloads/tapper
python3 -m http.server 8080
```

**Option 2: Node.js**
```bash
npx serve .
```

### Im Browser testen

1. Öffne: `http://localhost:8080`
2. Wähle eine Version aus dem Dropdown (z.B. "Tapper (Remember)")
3. Warte bis der Emulator geladen ist
4. Teste die Steuerung:
   - Pfeiltasten / WASD für Bewegung
   - Leertaste zum Bier servieren
5. Prüfe ob Sound funktioniert
6. Teste auf Mobile (Touch-Controls werden automatisch angezeigt)

---

## Hinweise

### CORS-Probleme vermeiden
- Immer über HTTP-Server öffnen, nicht als lokale Datei
- EmulatorJS CDN benötigt Internetverbindung

### Browser-Kompatibilität
- Chrome/Firefox: Volle Unterstützung
- Safari: Eingeschränkte WebAssembly-Threading-Unterstützung
- Mobile: EmulatorJS zeigt automatisch Touch-Controls

### Falls Spiel nicht startet
Bei .d64 Dateien muss manchmal manuell geladen werden:
1. Im Emulator F12 drücken (Konsole)
2. Eingeben: `LOAD"*",8,1` und Enter
3. Nach dem Laden: `RUN` und Enter

---

## Zusammenfassung

| Komponente | Technologie |
|------------|-------------|
| Emulator | EmulatorJS (CDN) |
| Core | vice_x64sc (cycle-accurate) |
| SID-Emulation | reSID (in VICE enthalten) |
| UI | Vanilla HTML/CSS/JS |
| Styling | C64-Retro-Design |
| Mobile | Automatische Touch-Controls |
