import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MATCH_DURATION_MS,
  type Direction,
  type PlayerColorId,
} from '@shared/constants';
import type { GameSnapshot, MatchResults, RoomState } from '@shared/types';
import { sound } from '../audio/sound';
import { BrandMark } from '../components/BrandMark';
import { GameCanvas } from '../components/GameCanvas';
import {
  ArrowLeftIcon,
  BombIcon,
  FlameIcon,
  ShieldIcon,
  SkullIcon,
} from '../components/Icons';
import { MuteButton } from '../components/MuteButton';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { ResultsOverlay } from '../components/ResultsOverlay';
import { TouchControls } from '../components/TouchControls';
import { useTouchControls } from '../hooks/useTouchControls';
import type { GameSocketActions } from '../net/useGameSocket';

interface GameScreenProps {
  room: RoomState;
  state: GameSnapshot | null;
  results: MatchResults | null;
  localPlayerId: string | null;
  muted: boolean;
  onToggleMute: () => void;
  actions: GameSocketActions;
}

interface HudPlayer {
  id: string;
  nickname: string;
  colorId: PlayerColorId;
  isBot: boolean;
  alive: boolean;
  kills: number;
}

const KEY_DIRECTIONS: Record<string, Direction> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
};

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function GameScreen({
  room,
  state,
  results,
  localPlayerId,
  muted,
  onToggleMute,
  actions,
}: GameScreenProps) {
  const showTouch = useTouchControls();
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);

  const localPlayer = state?.players.find((player) => player.id === localPlayerId) ?? null;
  const localAlive = localPlayer ? localPlayer.alive : true;
  const isPlaying = room.phase === 'playing' && !results;
  const inputEnabled = Boolean(
    isPlaying && state !== null && localPlayerId !== null && localAlive && !confirmLeaveOpen,
  );

  /* ---------------------------------------------------------------- */
  /* Input pipeline (keyboard + touch share one direction stack)       */
  /* ---------------------------------------------------------------- */
  const inputEnabledRef = useRef(false);
  const pressedRef = useRef<Direction[]>([]);
  const sentDirRef = useRef<Direction | null>(null);
  const seqRef = useRef(0);
  const sendInputRef = useRef(actions.sendInput);
  const placeBombRef = useRef(actions.placeBomb);
  sendInputRef.current = actions.sendInput;
  placeBombRef.current = actions.placeBomb;

  const syncDirection = useCallback(() => {
    const stack = pressedRef.current;
    const next = stack.length > 0 ? stack[stack.length - 1] : null;
    if (next === sentDirRef.current) return;
    sentDirRef.current = next;
    seqRef.current += 1;
    sendInputRef.current(next, seqRef.current);
  }, []);

  const pressDirection = useCallback(
    (direction: Direction) => {
      if (!inputEnabledRef.current) return;
      const stack = pressedRef.current;
      const existing = stack.indexOf(direction);
      if (existing >= 0) stack.splice(existing, 1);
      stack.push(direction);
      syncDirection();
    },
    [syncDirection],
  );

  const releaseDirection = useCallback(
    (direction: Direction) => {
      const stack = pressedRef.current;
      const existing = stack.indexOf(direction);
      if (existing >= 0) stack.splice(existing, 1);
      if (inputEnabledRef.current) {
        syncDirection();
      } else {
        sentDirRef.current = null;
      }
    },
    [syncDirection],
  );

  const handleTouchBomb = useCallback(() => {
    if (inputEnabledRef.current) placeBombRef.current();
  }, []);

  useEffect(() => {
    inputEnabledRef.current = inputEnabled;
    if (!inputEnabled) {
      const hadDirection = sentDirRef.current !== null;
      pressedRef.current = [];
      sentDirRef.current = null;
      if (hadDirection) {
        seqRef.current += 1;
        sendInputRef.current(null, seqRef.current);
      }
    }
  }, [inputEnabled]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!inputEnabledRef.current) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        if (!event.repeat) placeBombRef.current();
        return;
      }

      const direction = KEY_DIRECTIONS[event.code];
      if (direction) {
        event.preventDefault();
        if (!event.repeat) pressDirection(direction);
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const direction = KEY_DIRECTIONS[event.code];
      if (direction) releaseDirection(direction);
    };

    const onBlur = () => {
      pressedRef.current = [];
      if (inputEnabledRef.current) syncDirection();
      else sentDirRef.current = null;
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [pressDirection, releaseDirection, syncDirection]);

  /* ---------------------------------------------------------------- */
  /* One-shot victory / defeat fanfare                                 */
  /* ---------------------------------------------------------------- */
  const resultSoundKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!results) {
      resultSoundKeyRef.current = null;
      return;
    }
    const key = `${results.matchId}:${results.winnerId ?? 'draw'}:${results.reason}`;
    if (resultSoundKeyRef.current === key) return;
    resultSoundKeyRef.current = key;
    if (results.isDraw) return;
    if (results.winnerId === localPlayerId) sound.victory();
    else sound.defeat();
  }, [results, localPlayerId]);

  useEffect(() => {
    if (results || room.phase !== 'playing') setConfirmLeaveOpen(false);
  }, [results, room.phase]);

  /* ---------------------------------------------------------------- */
  /* HUD derived state                                                 */
  /* ---------------------------------------------------------------- */
  const remainingMs = state?.remainingMs ?? MATCH_DURATION_MS;
  const timerText = formatClock(remainingMs);
  const suddenDeath = state?.suddenDeath ?? false;
  const nextEventMs = state?.nextSuddenDeathMs ?? 0;
  const urgent = suddenDeath || remainingMs <= 30_000;
  const aliveCount = state?.aliveCount ?? room.players.length;

  const hudPlayers: HudPlayer[] = state
    ? state.players.map((player) => ({
        id: player.id,
        nickname: player.nickname,
        colorId: player.colorId,
        isBot: player.isBot,
        alive: player.alive,
        kills: player.kills,
      }))
    : room.players.map((player) => ({
        id: player.id,
        nickname: player.nickname,
        colorId: player.colorId,
        isBot: player.isBot,
        alive: true,
        kills: 0,
      }));

  const showTouchControls = showTouch && isPlaying && localAlive && !confirmLeaveOpen && state !== null;

  const requestLeave = () => {
    if (isPlaying && localAlive) {
      setConfirmLeaveOpen(true);
    } else {
      actions.leaveRoom();
    }
  };

  const confirmLeave = () => {
    setConfirmLeaveOpen(false);
    actions.leaveRoom();
  };

  return (
    <main
      className={`relative mx-auto flex min-h-screen w-full max-w-[1080px] flex-col px-3 pt-3 sm:px-5 sm:pt-4 ${
        showTouchControls ? 'pb-48' : 'pb-4'
      }`}
    >
      <header className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark compact />
          <span className="pill pill-cyan !px-2.5" title={`Room code ${room.code}`}>
            <span className="hidden font-bold text-slate-400 sm:inline">ROOM</span>
            <span className="code-chip">{room.code}</span>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <MuteButton muted={muted} onToggle={onToggleMute} />
          <button type="button" className="btn btn-secondary btn-sm" onClick={requestLeave}>
            <ArrowLeftIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </header>

      {/* HUD: timer + sudden death status + player chips */}
      <section
        className={`panel mt-3 flex flex-col gap-2.5 px-3 py-3 animate-slide-up sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-4 ${
          suddenDeath ? 'sudden-danger !border-rose-400/35' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-3 sm:justify-start">
          <div className="flex items-baseline gap-1.5">
            <span
              className={`timer-display text-3xl font-black leading-none sm:text-4xl ${
                urgent ? 'text-rose-300' : 'text-white'
              }`}
            >
              {timerText}
            </span>
            <span className="text-[0.6rem] font-extrabold uppercase tracking-[0.16em] text-slate-500">
              left
            </span>
          </div>

          <div className="flex flex-col gap-1">
            {suddenDeath ? (
              <span className="pill pill-red animate-pulse !py-0.5">
                <SkullIcon className="h-3.5 w-3.5" />
                SUDDEN DEATH
              </span>
            ) : (
              <span className={`pill !py-0.5 ${nextEventMs <= 10_000 ? 'pill-red' : 'pill-amber'}`}>
                <ShieldIcon className="h-3.5 w-3.5" />
                SUDDEN DEATH IN {formatClock(nextEventMs)}
              </span>
            )}
            <span className="text-[0.63rem] font-bold text-slate-400">
              {suddenDeath
                ? `Next steel block in ${(Math.max(0, nextEventMs) / 1000).toFixed(1)}s`
                : `${aliveCount} bomber${aliveCount === 1 ? '' : 's'} alive`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
          {hudPlayers.map((player) => {
            const isLocal = player.id === localPlayerId;
            return (
              <div
                key={player.id}
                className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 transition-colors ${
                  player.alive
                    ? 'border-white/10 bg-white/[0.045]'
                    : 'border-white/5 bg-black/25 opacity-60'
                } ${isLocal ? '!border-orange-300/45 ring-1 ring-orange-300/25' : ''}`}
              >
                <PlayerAvatar colorId={player.colorId} size="sm" dimmed={!player.alive} />
                <div className="min-w-0 pr-0.5">
                  <div className="flex items-center gap-1">
                    <span
                      className={`max-w-[5.6rem] truncate text-[0.72rem] font-extrabold sm:max-w-[7rem] ${
                        player.alive
                          ? 'text-white'
                          : 'text-slate-400 line-through decoration-slate-600'
                      }`}
                    >
                      {player.nickname}
                    </span>
                    {isLocal && (
                      <span className="rounded bg-orange-400/20 px-1 py-px text-[0.5rem] font-black uppercase tracking-wider text-orange-200">
                        You
                      </span>
                    )}
                    {player.isBot && (
                      <span className="rounded bg-sky-400/15 px-1 py-px text-[0.5rem] font-black uppercase tracking-wider text-sky-300">
                        Bot
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[0.6rem] font-extrabold">
                    {player.alive ? (
                      <span className="flex items-center gap-1 text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
                        Alive
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-rose-300/90">
                        <SkullIcon className="h-2.5 w-2.5" />
                        Out
                      </span>
                    )}
                    <span className="flex items-center gap-1 text-slate-400" title="Eliminations">
                      <FlameIcon className="h-2.5 w-2.5 text-orange-300" />
                      {player.kills}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Arena canvas */}
      <section className="mt-3 flex flex-1 flex-col items-center">
        <div className="game-column">
          <div className="game-stage">
            <div className="game-stage-inner">
              <GameCanvas state={state} localPlayerId={localPlayerId} />

              {!state && (
                <div className="absolute inset-0 z-10 grid place-items-center bg-[#0a1324]/90 backdrop-blur-sm">
                  <div className="text-center">
                    <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-orange-300/30 bg-orange-400/10 text-orange-300">
                      <BombIcon className="h-8 w-8 animate-bounce" />
                    </span>
                    <div className="mt-3 font-display text-xl font-black text-white">
                      Entering the arena…
                    </div>
                    <div className="mt-1 text-xs font-semibold text-slate-400">
                      Rolling crates and arming fuses
                    </div>
                  </div>
                </div>
              )}

              {state && !localAlive && !results && (
                <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 animate-slide-up">
                  <span className="pill pill-red !bg-[#1b0b14]/90 !px-3.5 !py-1.5 shadow-xl backdrop-blur-md">
                    <SkullIcon className="h-4 w-4" />
                    Eliminated — spectating
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="mt-2 hidden flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[0.66rem] font-bold uppercase tracking-[0.12em] text-slate-500 md:flex">
            <span className="flex items-center gap-1.5">
              <kbd className="rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[0.63rem] text-slate-200">
                WASD
              </kbd>
              /
              <kbd className="rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[0.63rem] text-slate-200">
                Arrows
              </kbd>
              Move
            </span>
            <span className="flex items-center gap-1.5">
              <kbd className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[0.63rem] text-slate-200">
                SPACE
              </kbd>
              Drop bomb
            </span>
            <span className="text-slate-600">•</span>
            <span>Grab power-ups · Dodge chain blasts · Last bomber wins</span>
          </div>
        </div>
      </section>

      {showTouchControls && (
        <TouchControls
          onDirectionDown={pressDirection}
          onDirectionUp={releaseDirection}
          onBomb={handleTouchBomb}
          disabled={!inputEnabled}
        />
      )}

      {results && (
        <ResultsOverlay
          results={results}
          room={room}
          localPlayerId={localPlayerId}
          onPlayAgain={() => actions.startGame()}
          onReturnToLobby={() => actions.returnToLobby()}
          onLeave={() => actions.leaveRoom()}
        />
      )}

      {confirmLeaveOpen && (
        <div
          className="fixed inset-0 z-[70] grid place-items-center bg-[#040812]/75 p-4 backdrop-blur-md animate-fade-in"
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-match-title"
        >
          <div className="panel w-full max-w-sm p-6 text-center animate-slide-up">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-500/15 text-rose-300">
              <ArrowLeftIcon className="h-6 w-6" />
            </span>
            <h2 id="leave-match-title" className="mt-4 font-display text-2xl font-black text-white">
              Leave this match?
            </h2>
            <p className="mt-2 text-sm font-semibold leading-relaxed text-slate-400">
              Your bomber will be eliminated and your squad will keep playing without you.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmLeaveOpen(false)}>
                Stay
              </button>
              <button type="button" className="btn btn-danger" onClick={confirmLeave}>
                Leave Match
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
