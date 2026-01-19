import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';

import * as db from './database.js';
import * as generator from './generator.js';
import { researchName, getResearchStatus } from './research.js';
import { checkDomainAvailability, getDomainCheckStatus } from './domainCheck.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// REST API Routes

// Create new session
app.post('/api/sessions', (req, res) => {
  const id = uuidv4();
  const session = db.createSession(id);
  res.json(session);
});

// Get session
app.get('/api/sessions/:id', (req, res) => {
  const session = db.getSession(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  res.json(session);
});

// Update session keywords and custom prompt
app.patch('/api/sessions/:id', (req, res) => {
  const { keywords, customPrompt } = req.body;
  if (keywords !== undefined && !Array.isArray(keywords)) {
    return res.status(400).json({ error: 'Keywords must be an array' });
  }
  const currentSession = db.getSession(req.params.id);
  if (!currentSession) {
    return res.status(404).json({ error: 'Session not found' });
  }
  const session = db.updateSessionKeywords(
    req.params.id,
    keywords ?? currentSession.context_keywords,
    customPrompt
  );
  res.json(session);
});

// Get favorites
app.get('/api/sessions/:id/favorites', (req, res) => {
  const favorites = db.getFavorites(req.params.id);
  res.json(favorites);
});

// Add favorite
app.post('/api/sessions/:id/favorites', (req, res) => {
  const { name, reasoning } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Name is required' });
  }
  const favorite = db.addFavorite(req.params.id, name, reasoning || '');

  // Async Domain-Check starten (nicht warten)
  if (favorite) {
    checkDomainAvailability(favorite.id).catch(err =>
      console.error('Domain check failed:', err)
    );
  }

  res.json(favorite);
});

// Delete favorite
app.delete('/api/favorites/:id', (req, res) => {
  db.deleteFavorite(parseInt(req.params.id));
  res.json({ success: true });
});

// Start research
app.post('/api/favorites/:id/research', async (req, res) => {
  const favoriteId = parseInt(req.params.id);
  try {
    const result = await researchName(favoriteId);
    res.json(result);
  } catch (error) {
    console.error('Research error:', error);
    res.status(500).json({ error: 'Research failed' });
  }
});

// Get research status
app.get('/api/favorites/:id/research', async (req, res) => {
  const favoriteId = parseInt(req.params.id);
  const status = await getResearchStatus(favoriteId);
  if (!status) {
    return res.status(404).json({ error: 'Favorite not found' });
  }
  res.json(status);
});

// Get domain check status
app.get('/api/favorites/:id/domain-check', (req, res) => {
  const favoriteId = parseInt(req.params.id);
  const status = getDomainCheckStatus(favoriteId);
  if (!status) {
    return res.status(404).json({ error: 'Favorite not found' });
  }
  res.json(status);
});

// Manual domain check (re-check)
app.post('/api/favorites/:id/domain-check', async (req, res) => {
  const favoriteId = parseInt(req.params.id);
  try {
    const result = await checkDomainAvailability(favoriteId);
    res.json(result);
  } catch (error) {
    console.error('Domain check error:', error);
    res.status(500).json({ error: 'Domain check failed' });
  }
});

// Get generated names history
app.get('/api/sessions/:id/names', (req, res) => {
  const limit = parseInt(req.query.limit as string) || 50;
  const names = db.getGeneratedNames(req.params.id, limit);
  res.json(names);
});

// Mark name as rejected
app.post('/api/sessions/:id/reject', (req, res) => {
  const { name } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Name is required' });
  }
  db.markNameAsRejected(req.params.id, name);
  res.json({ success: true });
});

// Mark name as accepted (gemerkt)
app.post('/api/sessions/:id/accept', (req, res) => {
  const { name } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Name is required' });
  }
  db.markNameAsAccepted(req.params.id, name);
  res.json({ success: true });
});

// Gemerkt endpoints
// Get all gemerkt items for session
app.get('/api/sessions/:id/gemerkt', (req, res) => {
  const items = db.getGemerktItems(req.params.id);
  res.json(items);
});

// Add new gemerkt item
app.post('/api/sessions/:id/gemerkt', (req, res) => {
  const { name, reasoning, score } = req.body;
  if (!name) {
    return res.status(400).json({ error: 'Name is required' });
  }
  const item = db.addGemerktItem(req.params.id, name, reasoning || '', score || 0);
  res.json(item);
});

// Update gemerkt item score/permanent
app.patch('/api/gemerkt/:id', (req, res) => {
  const { score, permanent } = req.body;
  const id = parseInt(req.params.id);
  const item = db.updateGemerktScore(id, score ?? 0, permanent ?? false);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }
  res.json(item);
});

// Delete gemerkt item
app.delete('/api/gemerkt/:id', (req, res) => {
  db.deleteGemerktItem(parseInt(req.params.id));
  res.json({ success: true });
});

// Get token usage stats for session
app.get('/api/sessions/:id/tokens', (req, res) => {
  const stats = db.getTokenUsageBySession(req.params.id);
  const byType = db.getTokenUsageBySessionAndType(req.params.id);
  res.json({
    total: stats || { total_prompt_tokens: 0, total_candidates_tokens: 0, total_tokens: 0, call_count: 0 },
    byType: byType || []
  });
});

// WebSocket handling
const sessionConnections = new Map<string, WebSocket>();

wss.on('connection', (ws) => {
  let currentSessionId: string | null = null;

  ws.on('message', async (message) => {
    try {
      const data = JSON.parse(message.toString());

      switch (data.type) {
        case 'join_session': {
          currentSessionId = data.sessionId;
          sessionConnections.set(currentSessionId!, ws);

          // Check if there's a pending direction
          const session = db.getSession(currentSessionId!);
          if (session?.awaiting_direction) {
            const pending = db.getPendingDirection(currentSessionId!);
            if (pending) {
              ws.send(JSON.stringify({
                type: 'direction_suggested',
                data: {
                  id: pending.id,
                  suggestion: pending.suggestion
                }
              }));
            }
          }

          generator.updateWebSocket(currentSessionId!, ws);
          ws.send(JSON.stringify({ type: 'joined', data: { sessionId: currentSessionId } }));
          break;
        }

        case 'start_generation': {
          if (currentSessionId) {
            generator.startGeneration(currentSessionId, ws);
          }
          break;
        }

        case 'pause_generation': {
          if (currentSessionId) {
            generator.pauseGeneration(currentSessionId);
          }
          break;
        }

        case 'resume_generation': {
          if (currentSessionId) {
            generator.resumeGeneration(currentSessionId, ws);
          }
          break;
        }

        case 'continue': {
          if (currentSessionId) {
            generator.continueAfterDirection(currentSessionId);
          }
          break;
        }

        case 'request_names': {
          if (currentSessionId) {
            generator.requestNames(currentSessionId);
          }
          break;
        }

        case 'respond_direction': {
          if (currentSessionId) {
            const { id, accepted } = data;
            generator.respondToDirection(currentSessionId, id, accepted);
            generator.continueAfterDirection(currentSessionId);
          }
          break;
        }
      }
    } catch (error) {
      console.error('WebSocket message error:', error);
    }
  });

  ws.on('close', () => {
    if (currentSessionId) {
      sessionConnections.delete(currentSessionId);
    }
  });
});

// Start server
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
