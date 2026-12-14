import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Direction, PlayerColorId } from '@shared/constants';
import type {
  ClientMessage,
  GameSnapshot,
  MatchResults,
  RoomState,
  ServerMessage,
} from '@shared/types';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export interface ToastMessage {
  id: number;
  message: string;
}

interface SocketState {
  clientId: string | null;
  room: RoomState | null;
  gameState: GameSnapshot | null;
  matchResults: MatchResults | null;
  toast: ToastMessage | null;
}

type SocketAction =
  | { type: 'welcome'; clientId: string }
  | { type: 'disconnected' }
  | { type: 'left_room' }
  | { type: 'room_update'; room: RoomState }
  | { type: 'game_state'; state: GameSnapshot }
  | { type: 'match_over'; results: MatchResults }
  | { type: 'error_message'; id: number; message: string }
  | { type: 'clear_toast'; id: number };

const initialState: SocketState = {
  clientId: null,
  room: null,
  gameState: null,
  matchResults: null,
  toast: null,
};

function reducer(state: SocketState, action: SocketAction): SocketState {
  switch (action.type) {
    case 'welcome':
      return { ...state, clientId: action.clientId };

    case 'disconnected':
      return {
        ...state,
        clientId: null,
        room: null,
        gameState: null,
        matchResults: null,
      };

    case 'left_room':
      return { ...state, room: null, gameState: null, matchResults: null };

    case 'room_update': {
      const room = action.room;
      if (room.phase === 'playing') {
        const sameMatch =
          state.room?.phase === 'playing' &&
          state.room.matchId === room.matchId &&
          state.gameState?.matchId === room.matchId;
        return {
          ...state,
          room,
          gameState: sameMatch ? state.gameState : null,
          matchResults: null,
        };
      }
      if (room.phase === 'ended') {
        return {
          ...state,
          room,
          matchResults: room.results ?? state.matchResults,
          gameState: state.gameState,
        };
      }
      return { ...state, room, gameState: null, matchResults: null };
    }

    case 'game_state': {
      if (!state.room || state.room.phase !== 'playing') return state;
      if (action.state.matchId !== state.room.matchId) return state;
      return { ...state, gameState: action.state };
    }

    case 'match_over': {
      if (!state.room || action.results.matchId !== state.room.matchId) return state;
      return {
        ...state,
        matchResults: action.results,
        room: { ...state.room, phase: 'ended', results: action.results },
      };
    }

    case 'error_message':
      return { ...state, toast: { id: action.id, message: action.message } };

    case 'clear_toast':
      return state.toast?.id === action.id ? { ...state, toast: null } : state;

    default:
      return state;
  }
}

function isServerMessage(value: unknown): value is ServerMessage {
  if (typeof value !== 'object' || value === null) return false;
  return typeof (value as { type?: unknown }).type === 'string';
}

function buildSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

/**
 * Render cold-start friendly WebSocket connection manager.
 * - Same-origin URL derived from window.location (localhost dev proxy or *.onrender.com)
 * - Automatic exponential-backoff reconnect (1s, 2s, 4s, 8s cap, then 8s)
 * - Connection-attempt watchdog so half-open wake-up attempts retry quickly
 */
export function useGameSocket() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [attempt, setAttempt] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const toastCounterRef = useRef(0);

  useEffect(() => {
    if (!state.toast) return;
    const toastId = state.toast.id;
    const timer = window.setTimeout(() => {
      dispatch({ type: 'clear_toast', id: toastId });
    }, 4200);
    return () => window.clearTimeout(timer);
  }, [state.toast]);

  useEffect(() => {
    let disposed = false;
    let retryTimer: number | null = null;
    let connectGuard: number | null = null;
    let retryCount = 0;
    let everOpened = false;

    const scheduleReconnect = (): void => {
      if (disposed || retryTimer !== null) return;
      const delay = Math.min(8000, 1000 * 2 ** Math.min(retryCount, 3));
      retryCount += 1;
      setStatus(everOpened ? 'reconnecting' : 'connecting');
      setAttempt(retryCount);
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        connect();
      }, delay);
    };

    const handleServerMessage = (message: ServerMessage): void => {
      switch (message.type) {
        case 'welcome':
          dispatch({ type: 'welcome', clientId: message.clientId });
          break;
        case 'room_update':
          dispatch({ type: 'room_update', room: message.room });
          break;
        case 'game_state':
          dispatch({ type: 'game_state', state: message.state });
          break;
        case 'match_over':
          dispatch({ type: 'match_over', results: message.results });
          break;
        case 'left_room':
          dispatch({ type: 'left_room' });
          break;
        case 'error':
          toastCounterRef.current += 1;
          dispatch({
            type: 'error_message',
            id: toastCounterRef.current,
            message: message.message,
          });
          break;
        case 'pong':
          break;
      }
    };

    const connect = (): void => {
      if (disposed) return;

      setStatus(everOpened ? 'reconnecting' : 'connecting');

      let socket: WebSocket;
      try {
        socket = new WebSocket(buildSocketUrl());
      } catch {
        scheduleReconnect();
        return;
      }
      wsRef.current = socket;

      connectGuard = window.setTimeout(() => {
        if (socket.readyState === WebSocket.CONNECTING) {
          try {
            socket.close();
          } catch {
            // Ignore: close handler will trigger reconnect.
          }
        }
      }, 15_000);

      socket.onopen = () => {
        if (connectGuard !== null) {
          window.clearTimeout(connectGuard);
          connectGuard = null;
        }
        if (disposed || wsRef.current !== socket) {
          try {
            socket.close();
          } catch {
            // Ignore.
          }
          return;
        }
        retryCount = 0;
        everOpened = true;
        setStatus('connected');
        setAttempt(0);
      };

      socket.onmessage = (event: MessageEvent) => {
        if (disposed) return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (!isServerMessage(parsed)) return;
        handleServerMessage(parsed);
      };

      socket.onerror = () => {
        // Browsers always follow an error with close; reconnect is handled there.
      };

      socket.onclose = () => {
        if (connectGuard !== null) {
          window.clearTimeout(connectGuard);
          connectGuard = null;
        }
        if (disposed) return;
        if (wsRef.current === socket) wsRef.current = null;
        dispatch({ type: 'disconnected' });
        scheduleReconnect();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (connectGuard !== null) window.clearTimeout(connectGuard);
      const socket = wsRef.current;
      wsRef.current = null;
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        try {
          socket.close();
        } catch {
          // Ignore.
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = useCallback((message: ClientMessage): boolean => {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }, []);

  const notify = useCallback((message: string): void => {
    toastCounterRef.current += 1;
    dispatch({ type: 'error_message', id: toastCounterRef.current, message });
  }, []);

  const actions = useMemo(
    () => ({
      createRoom: (nickname: string, colorId: PlayerColorId): boolean =>
        send({ type: 'create_room', nickname, colorId }),
      joinRoom: (roomCode: string, nickname: string, colorId: PlayerColorId): boolean =>
        send({ type: 'join_room', roomCode, nickname, colorId }),
      quickJoin: (nickname: string, colorId: PlayerColorId): boolean =>
        send({ type: 'quick_join', nickname, colorId }),
      updatePlayer: (patch: { nickname?: string; colorId?: PlayerColorId }): boolean =>
        send({ type: 'update_player', ...patch }),
      toggleReady: (ready: boolean): boolean => send({ type: 'toggle_ready', ready }),
      addBot: (): boolean => send({ type: 'add_bot' }),
      removeBot: (botId?: string): boolean =>
        send(botId ? { type: 'remove_bot', botId } : { type: 'remove_bot' }),
      startGame: (): boolean => send({ type: 'start_game' }),
      returnToLobby: (): boolean => send({ type: 'return_to_lobby' }),
      leaveRoom: (): boolean => {
        const sent = send({ type: 'leave_room' });
        dispatch({ type: 'left_room' });
        return sent;
      },
      sendInput: (direction: Direction | null, seq: number): boolean =>
        send({ type: 'input', seq, direction }),
      placeBomb: (): boolean => send({ type: 'place_bomb' }),
    }),
    [send],
  );

  return {
    status,
    attempt,
    clientId: state.clientId,
    room: state.room,
    gameState: state.gameState,
    matchResults: state.matchResults,
    toast: state.toast,
    actions,
    notify,
  };
}

export type GameSocketActions = ReturnType<typeof useGameSocket>['actions'];
