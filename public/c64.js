const C64 = {
  state: 'boot', // 'boot', 'ready', 'menu', 'game'
  selectedIndex: 0,
  emulatorLoaded: false,
  contentEl: null,
  emulatorContainer: null,
  c64Screen: null,
  exitGameLink: null,

  // Spiele-Registry
  games: [
    {
      id: 'tapper-rsk',
      name: 'TAPPER (RSK)',
      file: 'roms/Tapper_(RSK).d64',
      description: 'RSK VERSION'
    },
    {
      id: 'tapper-tdt',
      name: 'TAPPER (TDT)',
      file: 'roms/Tapper_(TDT).t64',
      description: 'TDT TAPE VERSION'
    }
  ],

  // Initialisierung
  init() {
    this.contentEl = document.getElementById('c64-content');
    this.emulatorContainer = document.getElementById('emulator-container');
    this.c64Screen = document.querySelector('.c64-screen');
    this.exitGameLink = document.getElementById('exit-game-link');

    this.exitGameLink.addEventListener('click', (e) => {
      e.preventDefault();
      this.exitGame();
    });

    this.boot();
    this.setupKeyboard();
  },

  // Boot-Sequenz mit Typing-Effekt
  async boot() {
    const bootText = [
      '',
      '    **** COMMODORE 64 BASIC V2 ****',
      '',
      ' 64K RAM SYSTEM  38911 BASIC BYTES FREE',
      '',
      'READY.'
    ];

    this.contentEl.innerHTML = '';

    for (const line of bootText) {
      await this.typeLine(line);
    }

    this.state = 'ready';

    // Nach kurzer Pause das Menu zeigen
    await this.delay(500);
    this.showMenu();
  },

  // Zeile mit Typing-Effekt ausgeben
  typeLine(text, delay = 30) {
    return new Promise(resolve => {
      const lineEl = document.createElement('div');
      this.contentEl.appendChild(lineEl);

      let i = 0;
      const type = () => {
        if (i < text.length) {
          lineEl.textContent += text[i];
          i++;
          setTimeout(type, delay);
        } else {
          resolve();
        }
      };

      if (text.length === 0) {
        resolve();
      } else {
        type();
      }
    });
  },

  // Verzoegerung
  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  },

  // Blinkenden Cursor anzeigen
  showCursor() {
    const cursorLine = document.createElement('div');
    cursorLine.innerHTML = '<span class="cursor"></span>';
    this.contentEl.appendChild(cursorLine);
  },

  // Spiele-Menu anzeigen
  async showMenu() {
    this.state = 'menu';
    this.selectedIndex = 0;

    await this.typeLine('');
    await this.typeLine('LOAD GAME:', 50);
    await this.typeLine('');

    const menuContainer = document.createElement('div');
    menuContainer.className = 'game-menu';
    menuContainer.id = 'game-menu';

    this.games.forEach((game, index) => {
      const item = document.createElement('div');
      item.className = 'game-menu-item' + (index === 0 ? ' selected' : '');
      item.dataset.index = index;
      item.innerHTML = `<span class="game-name">${game.name}</span>`;

      item.addEventListener('click', () => {
        this.selectedIndex = index;
        this.updateMenuSelection();
        this.startEmulator();
      });

      menuContainer.appendChild(item);
    });

    this.contentEl.appendChild(menuContainer);

    // Beschreibung anzeigen
    const descEl = document.createElement('div');
    descEl.className = 'game-description';
    descEl.id = 'game-description';
    descEl.textContent = this.games[0].description;
    this.contentEl.appendChild(descEl);

    await this.typeLine('');
    await this.typeLine('PFEILTASTEN: NAVIGIEREN');
    await this.typeLine('ENTER: STARTEN');

    this.showCursor();
  },

  // Menu-Auswahl aktualisieren
  updateMenuSelection() {
    const items = document.querySelectorAll('.game-menu-item');
    items.forEach((item, index) => {
      item.classList.toggle('selected', index === this.selectedIndex);
    });

    const descEl = document.getElementById('game-description');
    if (descEl) {
      descEl.textContent = this.games[this.selectedIndex].description;
    }
  },

  // Keyboard Handler
  setupKeyboard() {
    document.addEventListener('keydown', (e) => {
      if (this.state === 'menu') {
        switch (e.key) {
          case 'ArrowUp':
            e.preventDefault();
            this.selectedIndex = Math.max(0, this.selectedIndex - 1);
            this.updateMenuSelection();
            break;
          case 'ArrowDown':
            e.preventDefault();
            this.selectedIndex = Math.min(this.games.length - 1, this.selectedIndex + 1);
            this.updateMenuSelection();
            break;
          case 'Enter':
            e.preventDefault();
            this.startEmulator();
            break;
        }
      }

      // ESC zurueck zum Menu
      if (e.key === 'Escape' && this.state === 'game') {
        this.exitGame();
      }
    });
  },

  // EmulatorJS starten
  startEmulator() {
    const selectedGame = this.games[this.selectedIndex];

    // UI umschalten
    this.c64Screen.classList.add('hidden');
    this.emulatorContainer.classList.remove('hidden');
    this.exitGameLink.classList.remove('hidden');
    this.state = 'game';

    // EmulatorJS Konfiguration
    window.EJS_player = '#game';
    window.EJS_core = 'vice_x64sc';
    window.EJS_gameUrl = selectedGame.file;
    window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
    window.EJS_startOnLoaded = true;
    window.EJS_volume = 0.7;
    window.EJS_language = 'en-US'; // Use correct locale code (en-US.json exists on CDN)

    // Loader Script einfuegen (falls noch nicht geladen)
    if (!this.emulatorLoaded) {
      const script = document.createElement('script');
      script.src = 'https://cdn.emulatorjs.org/stable/data/loader.js';
      script.onload = () => {
        this.emulatorLoaded = true;
      };
      document.body.appendChild(script);
    } else {
      // Emulator neu laden wenn bereits geladen
      if (window.EJS_emulator) {
        window.EJS_emulator.changeGame(selectedGame.file);
      }
    }
  },

  // Spiel beenden
  exitGame() {
    this.state = 'menu';

    // UI zuruecksetzen
    this.c64Screen.classList.remove('hidden');
    this.emulatorContainer.classList.add('hidden');
    this.exitGameLink.classList.add('hidden');

    // Emulator stoppen und Container leeren
    if (window.EJS_emulator) {
      try {
        window.EJS_emulator.pause();
      } catch (e) {
        // Ignorieren wenn Emulator nicht pausierbar
      }
    }

    // Game container leeren und neu erstellen
    const gameEl = document.getElementById('game');
    if (gameEl) {
      gameEl.innerHTML = '';
    }

    // Emulator-Referenz zuruecksetzen fuer naechsten Start
    this.emulatorLoaded = false;
    window.EJS_emulator = null;

    // Menu neu anzeigen
    this.contentEl.innerHTML = '';
    this.boot();
  }
};

// Start
document.addEventListener('DOMContentLoaded', () => C64.init());
