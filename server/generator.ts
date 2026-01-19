import { WebSocket } from 'ws';
import * as db from './database.js';
import { generateNames, generateDirectionSuggestion, GenerationContext } from './gemini.js';

interface SessionState {
  sessionId: string;
  ws: WebSocket;
  isActive: boolean;
  batchCount: number;
}

const activeSessions = new Map<string, SessionState>();

export function startGeneration(sessionId: string, ws: WebSocket) {
  const state: SessionState = {
    sessionId,
    ws,
    isActive: true,
    batchCount: 0
  };

  db.updateSessionState(sessionId, false, false);
  activeSessions.set(sessionId, state);

  // Generate first batch immediately
  generateBatch(state);
}

export function pauseGeneration(sessionId: string) {
  const state = activeSessions.get(sessionId);
  if (state) {
    state.isActive = false;
  }
  db.updateSessionState(sessionId, true, false);
}

export function resumeGeneration(sessionId: string, ws: WebSocket) {
  const state = activeSessions.get(sessionId);
  if (state) {
    state.ws = ws;
    state.isActive = true;
    db.updateSessionState(sessionId, false, false);
  } else {
    startGeneration(sessionId, ws);
  }
}

export function requestNames(sessionId: string) {
  const state = activeSessions.get(sessionId);
  if (state && state.isActive) {
    generateBatch(state);
  }
}

export function continueAfterDirection(sessionId: string) {
  const state = activeSessions.get(sessionId);
  if (state) {
    state.isActive = true;
    db.updateSessionState(sessionId, false, false);
    generateBatch(state);
  }
}

export function stopGeneration(sessionId: string) {
  const state = activeSessions.get(sessionId);
  if (state) {
    state.isActive = false;
  }
  activeSessions.delete(sessionId);
}

export function updateWebSocket(sessionId: string, ws: WebSocket) {
  const state = activeSessions.get(sessionId);
  if (state) {
    state.ws = ws;
  }
}

async function generateBatch(state: SessionState) {
  const { sessionId, ws } = state;

  if (!state.isActive) return;

  try {
    const session = db.getSession(sessionId);
    if (!session || session.awaiting_direction) {
      return;
    }

    // Build context
    const previousNames = db.getGeneratedNames(sessionId).map(n => n.name);
    const rejectedNames = db.getRejectedNames(sessionId).map(n => n.name);
    const acceptedNames = db.getAcceptedNames(sessionId).map(n => n.name);  // Gemerkt
    const favorites = db.getFavorites(sessionId).map(f => f.name);
    const acceptedDirections = db.getAcceptedDirections(sessionId).map(d => d.suggestion);

    // Combine gemerkt + favoriten as liked names
    const likedNames = [...new Set([...acceptedNames, ...favorites])];

    const context: GenerationContext = {
      keywords: session.context_keywords,
      customPrompt: session.custom_prompt || '',
      previousNames,
      rejectedNames,
      favorites: likedNames,  // Now includes both gemerkt and favoriten
      acceptedDirections
    };

    // Generate names
    const batchNumber = db.getLatestBatchNumber(sessionId) + 1;
    const result = await generateNames(context);

    // Track token usage
    db.addTokenUsage(
      sessionId,
      'generate_names',
      result.tokenUsage.promptTokens,
      result.tokenUsage.candidatesTokens,
      result.tokenUsage.totalTokens
    );

    // Send token update to client
    sendTokenUpdate(sessionId, ws);

    if (result.names.length > 0) {
      // Save to database
      db.addGeneratedNames(sessionId, result.names, batchNumber);

      // Send to client
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'names_generated',
          data: {
            names: result.names,
            batchNumber
          }
        }));
      }
    }

    state.batchCount++;

    // Every 3 batches, suggest a new direction (as swipable card)
    if (state.batchCount % 3 === 0) {
      await suggestDirection(state, context);
    }

  } catch (error) {
    console.error('Error generating batch:', error);
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'error',
        data: { message: 'Fehler bei der Generierung.' }
      }));
    }
  }
}

async function suggestDirection(state: SessionState, context: GenerationContext) {
  const { sessionId, ws } = state;

  try {
    const result = await generateDirectionSuggestion(context);

    // Track token usage
    db.addTokenUsage(
      sessionId,
      'generate_direction',
      result.tokenUsage.promptTokens,
      result.tokenUsage.candidatesTokens,
      result.tokenUsage.totalTokens
    );

    // Send token update to client
    sendTokenUpdate(sessionId, ws);

    if (result.suggestion) {
      const suggestionId = db.addDirectionSuggestion(sessionId, result.suggestion);

      // Send as swipable card (don't pause generation)
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'direction_card',
          data: {
            id: suggestionId,
            suggestion: result.suggestion
          }
        }));
      }
    }
  } catch (error) {
    console.error('Error generating direction suggestion:', error);
  }
}

function sendTokenUpdate(sessionId: string, ws: WebSocket) {
  const tokenStats = db.getTokenUsageBySession(sessionId);
  if (ws.readyState === WebSocket.OPEN && tokenStats) {
    ws.send(JSON.stringify({
      type: 'token_update',
      data: {
        totalPromptTokens: tokenStats.total_prompt_tokens || 0,
        totalCandidatesTokens: tokenStats.total_candidates_tokens || 0,
        totalTokens: tokenStats.total_tokens || 0,
        callCount: tokenStats.call_count || 0
      }
    }));
  }
}

export function respondToDirection(sessionId: string, suggestionId: number, accepted: boolean) {
  db.respondToDirection(suggestionId, accepted);
  db.updateSessionState(sessionId, false, false);
}
