import { useCallback, useEffect, useState } from 'react';
import {
  NICKNAME_MAX_LENGTH,
  isPlayerColorId,
  type PlayerColorId,
} from '@shared/constants';
import { sound } from './audio/sound';
import { Background } from './components/Background';
import { ConnectionBanner } from './components/ConnectionBanner';
import { Toast } from './components/Toast';
import { useGameSocket } from './net/useGameSocket';
import { GameScreen } from './screens/GameScreen';
import { LobbyScreen } from './screens/LobbyScreen';
import { MenuScreen } from './screens/MenuScreen';

const NICKNAME_KEY = 'pragmatic-bomberman-nickname';
const COLOR_KEY = 'pragmatic-bomberman-color';

function readStoredNickname(): string {
  try {
    const stored = window.localStorage.getItem(NICKNAME_KEY);
    if (stored && stored.trim()) return stored.trim().slice(0, NICKNAME_MAX_LENGTH);
  } catch {
    // Ignore storage errors.
  }
  return 'Bomber';
}

function readStoredColor(): PlayerColorId {
  try {
    const stored = window.localStorage.getItem(COLOR_KEY);
    if (isPlayerColorId(stored)) return stored;
  } catch {
    // Ignore storage errors.
  }
  return 'coral';
}

export default function App() {
  const socket = useGameSocket();
  const [nickname, setNickname] = useState<string>(readStoredNickname);
  const [colorId, setColorId] = useState<PlayerColorId>(readStoredColor);
  const [muted, setMuted] = useState<boolean>(() => sound.isMuted);

  useEffect(() => {
    try {
      window.localStorage.setItem(NICKNAME_KEY, nickname);
    } catch {
      // Ignore storage errors.
    }
  }, [nickname]);

  useEffect(() => {
    try {
      window.localStorage.setItem(COLOR_KEY, colorId);
    } catch {
      // Ignore storage errors.
    }
  }, [colorId]);

  // Web Audio must be unlocked by the first user gesture.
  useEffect(() => {
    const unlock = () => sound.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((previous) => {
      const next = !previous;
      sound.setMuted(next);
      return next;
    });
  }, []);

  const connected = socket.status === 'connected';
  const safeNickname = nickname.trim().slice(0, NICKNAME_MAX_LENGTH) || 'Bomber';

  const notifyIfOffline = (sent: boolean) => {
    if (!sent) socket.notify('Still connecting to the game server — try again in a moment.');
  };

  const handleCreateRoom = () => {
    notifyIfOffline(socket.actions.createRoom(safeNickname, colorId));
  };

  const handleQuickJoin = () => {
    notifyIfOffline(socket.actions.quickJoin(safeNickname, colorId));
  };

  const handleJoinRoom = (code: string) => {
    notifyIfOffline(socket.actions.joinRoom(code, safeNickname, colorId));
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden text-slate-100">
      <Background />
      <ConnectionBanner status={socket.status} attempt={socket.attempt} />
      <Toast toast={socket.toast} />

      {!socket.room ? (
        <MenuScreen
          connected={connected}
          nickname={nickname}
          colorId={colorId}
          muted={muted}
          onNicknameChange={(value) => setNickname(value.slice(0, NICKNAME_MAX_LENGTH))}
          onColorChange={setColorId}
          onToggleMute={toggleMute}
          onCreateRoom={handleCreateRoom}
          onQuickJoin={handleQuickJoin}
          onJoinRoom={handleJoinRoom}
        />
      ) : socket.room.phase === 'lobby' ? (
        <LobbyScreen
          room={socket.room}
          localPlayerId={socket.clientId ?? ''}
          muted={muted}
          onToggleMute={toggleMute}
          onLeave={() => socket.actions.leaveRoom()}
          onToggleReady={(ready) => socket.actions.toggleReady(ready)}
          onAddBot={() => socket.actions.addBot()}
          onRemoveBot={(botId) => socket.actions.removeBot(botId)}
          onStartGame={() => socket.actions.startGame()}
          onUpdateColor={(nextColor) => socket.actions.updatePlayer({ colorId: nextColor })}
          onNotify={socket.notify}
        />
      ) : (
        <GameScreen
          key={`${socket.room.code}-${socket.room.matchId}`}
          room={socket.room}
          state={socket.gameState}
          results={socket.matchResults ?? socket.room.results}
          localPlayerId={socket.clientId}
          muted={muted}
          onToggleMute={toggleMute}
          actions={socket.actions}
        />
      )}
    </div>
  );
}
