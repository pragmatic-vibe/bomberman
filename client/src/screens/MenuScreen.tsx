import { useState, type FormEvent } from 'react';
import {
  NICKNAME_MAX_LENGTH,
  POWER_UP_TYPES,
  type PlayerColorId,
} from '@shared/constants';
import { POWER_UP_META } from '@shared/types';
import { BrandMark } from '../components/BrandMark';
import { ColorPicker } from '../components/ColorPicker';
import {
  BoltIcon,
  BombIcon,
  ChevronRightIcon,
  FlameIcon,
  GamepadIcon,
  PlayIcon,
  PlusIcon,
  ShieldIcon,
  SparklesIcon,
  UsersIcon,
} from '../components/Icons';
import { MuteButton } from '../components/MuteButton';
import { PowerUpBadge } from '../components/PowerUpBadge';

interface MenuScreenProps {
  connected: boolean;
  nickname: string;
  colorId: PlayerColorId;
  muted: boolean;
  onNicknameChange: (value: string) => void;
  onColorChange: (colorId: PlayerColorId) => void;
  onToggleMute: () => void;
  onCreateRoom: () => void;
  onQuickJoin: () => void;
  onJoinRoom: (code: string) => void;
}

const STEPS = [
  {
    title: 'Blast the crates',
    text: 'Drop bombs to shatter wooden crates. Steel pillars and the outer wall never budge.',
    icon: BombIcon,
    tone: 'text-orange-300 bg-orange-400/10 border-orange-300/25',
  },
  {
    title: 'Grab power-ups',
    text: 'Crates drop extra bombs, bigger flames, speed boosts, and bomb-kicking boots.',
    icon: SparklesIcon,
    tone: 'text-amber-200 bg-amber-400/10 border-amber-300/25',
  },
  {
    title: 'Outlast everyone',
    text: 'Stomp out your rivals, dodge chain reactions, and survive the sudden-death spiral.',
    icon: FlameIcon,
    tone: 'text-rose-300 bg-rose-400/10 border-rose-300/25',
  },
] as const;

export function MenuScreen({
  connected,
  nickname,
  colorId,
  muted,
  onNicknameChange,
  onColorChange,
  onToggleMute,
  onCreateRoom,
  onQuickJoin,
  onJoinRoom,
}: MenuScreenProps) {
  const [joinCode, setJoinCode] = useState('');

  const handleJoinSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!connected || joinCode.length !== 4) return;
    onJoinRoom(joinCode);
  };

  return (
    <main
      className={`relative mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 pb-10 sm:px-6 ${
        connected ? 'pt-5 sm:pt-7' : 'pt-24 sm:pt-7'
      }`}
    >
      <header className="flex items-center justify-between gap-3">
        <BrandMark />
        <div className="flex items-center gap-2">
          <span className={`pill ${connected ? 'pill-green' : 'pill-amber'}`}>
            <span className={`status-dot ${connected ? 'text-emerald-400' : 'animate-pulse text-amber-300'}`} />
            {connected ? 'Server online' : 'Waking server'}
          </span>
          <MuteButton muted={muted} onToggle={onToggleMute} />
        </div>
      </header>

      <section className="mx-auto mt-8 max-w-3xl text-center sm:mt-12">
        <span className="pill pill-amber mx-auto animate-slide-up">
          <SparklesIcon className="h-3.5 w-3.5" />
          2–4 PLAYERS · REAL-TIME ARENA · AI BOTS
        </span>
        <h1 className="title-glow mt-4 font-display text-[2.85rem] font-black leading-[0.88] sm:text-7xl lg:text-[5.25rem]">
          <span className="block text-white">PLANT. DODGE.</span>
          <span className="text-fire block">BOOM.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm font-semibold leading-relaxed text-slate-300/90 sm:text-base">
          Classic grid-based bomb warfare, rebuilt for the browser. Pick a color, grab a room code,
          and blow your friends off the board before the arena collapses.
        </p>
      </section>

      <section className="mt-8 grid items-start gap-5 lg:mt-10 lg:grid-cols-[1.12fr_0.88fr]">
        {/* ---------------------------------------------------------- */}
        {/* Entry card                                                 */}
        {/* ---------------------------------------------------------- */}
        <div className="panel overflow-hidden p-5 animate-slide-up sm:p-7">
          <div
            className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full opacity-30 blur-3xl"
            style={{ background: 'radial-gradient(circle, #ff9948, transparent 68%)' }}
          />
          <div className="relative flex items-start justify-between gap-4">
            <div>
              <div className="eyebrow">Enter the arena</div>
              <h2 className="mt-1 font-display text-2xl font-black text-white sm:text-3xl">
                Choose your bomber
              </h2>
            </div>
            <div className="hidden h-12 w-12 place-items-center rounded-2xl border border-orange-300/25 bg-orange-400/10 text-orange-300 sm:grid">
              <BombIcon className="h-7 w-7 animate-floaty" />
            </div>
          </div>

          <div className="relative mt-6 grid gap-5">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label htmlFor="nickname" className="eyebrow">
                  Bomber nickname
                </label>
                <span className="text-[0.68rem] font-bold text-slate-400">
                  {nickname.length}/{NICKNAME_MAX_LENGTH}
                </span>
              </div>
              <input
                id="nickname"
                className="input-field text-base"
                value={nickname}
                onChange={(event) => onNicknameChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && connected) onQuickJoin();
                }}
                maxLength={NICKNAME_MAX_LENGTH}
                placeholder="Your bomber name"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>

            <ColorPicker value={colorId} onChange={onColorChange} />

            <div className="mt-1 grid gap-3">
              <button
                type="button"
                className="btn btn-primary btn-lg w-full"
                disabled={!connected}
                onClick={onQuickJoin}
              >
                <PlayIcon className="h-5 w-5" />
                Quick Join
                <span className="ml-1 hidden rounded-full bg-black/15 px-2.5 py-1 text-[0.66rem] font-black uppercase tracking-wider text-orange-950/80 sm:inline">
                  Jump into a lobby
                </span>
                <ChevronRightIcon className="ml-auto h-5 w-5 opacity-70" />
              </button>

              <button
                type="button"
                className="btn btn-secondary w-full"
                disabled={!connected}
                onClick={onCreateRoom}
              >
                <PlusIcon className="h-4 w-4 text-emerald-300" />
                Create a Room
                <span className="ml-auto text-[0.7rem] font-bold uppercase tracking-wider text-slate-400">
                  Get a 4-letter code
                </span>
              </button>
            </div>

            <div className="flex items-center gap-3 py-1">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-[0.66rem] font-extrabold uppercase tracking-[0.18em] text-slate-400">
                or join with a room code
              </span>
              <div className="h-px flex-1 bg-white/10" />
            </div>

            <form onSubmit={handleJoinSubmit} className="flex gap-2.5">
              <input
                aria-label="4-letter room code"
                className="input-field code-chip min-w-0 flex-1 text-center text-lg uppercase sm:text-xl"
                value={joinCode}
                onChange={(event) => {
                  const next = event.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4);
                  setJoinCode(next);
                }}
                maxLength={4}
                placeholder="CODE"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
              <button
                type="submit"
                className="btn btn-secondary shrink-0 px-5"
                disabled={!connected || joinCode.length !== 4}
              >
                <UsersIcon className="h-4 w-4 text-sky-300" />
                Join Room
              </button>
            </form>

            {!connected && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-300/20 bg-amber-400/10 px-3.5 py-2.5 text-xs font-bold text-amber-100/85">
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-300" />
                Waiting for the game server — buttons unlock the moment it wakes up.
              </div>
            )}
          </div>
        </div>

        {/* ---------------------------------------------------------- */}
        {/* How to play + power-ups                                     */}
        {/* ---------------------------------------------------------- */}
        <aside className="grid gap-4">
          <div className="panel p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <div>
                <div className="eyebrow">How to play</div>
                <h2 className="mt-1 font-display text-xl font-black text-white sm:text-2xl">
                  Last bomber standing
                </h2>
              </div>
              <GamepadIcon className="h-7 w-7 text-sky-300/80" />
            </div>

            <ol className="mt-5 space-y-4">
              {STEPS.map((step, index) => {
                const Icon = step.icon;
                return (
                  <li key={step.title} className="flex gap-3.5">
                    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border ${step.tone}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-[0.65rem] font-black text-slate-500">0{index + 1}</span>
                        <h3 className="text-sm font-extrabold text-white">{step.title}</h3>
                      </div>
                      <p className="mt-0.5 text-xs font-medium leading-relaxed text-slate-400">
                        {step.text}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className="mt-5 rounded-2xl border border-white/10 bg-black/25 p-4">
              <div className="eyebrow mb-3">Controls</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-2 flex items-center gap-1.5 text-[0.68rem] font-extrabold uppercase tracking-wider text-slate-400">
                    <GamepadIcon className="h-3.5 w-3.5" /> Desktop
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-200">
                    <kbd className="rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[0.65rem]">WASD</kbd>
                    <span className="text-slate-500">/</span>
                    <kbd className="rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[0.65rem]">↑↓←→</kbd>
                    <span className="text-slate-400">move</span>
                    <kbd className="ml-1 rounded-md border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[0.65rem]">SPACE</kbd>
                    <span className="text-slate-400">bomb</span>
                  </div>
                </div>
                <div>
                  <div className="mb-2 flex items-center gap-1.5 text-[0.68rem] font-extrabold uppercase tracking-wider text-slate-400">
                    <BoltIcon className="h-3.5 w-3.5" /> Touch
                  </div>
                  <p className="text-xs font-semibold leading-relaxed text-slate-300">
                    A translucent D-pad + bomb button appears automatically on phones and tablets.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="panel p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <div>
                <div className="eyebrow">Crate drops</div>
                <h2 className="mt-1 font-display text-lg font-black text-white">Power-ups</h2>
              </div>
              <span className="pill pill-cyan">35% drop chance</span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {POWER_UP_TYPES.map((type) => (
                <div
                  key={type}
                  className="panel-soft flex items-center gap-2.5 p-2.5"
                >
                  <PowerUpBadge type={type} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-white">{POWER_UP_META[type].shortLabel}</div>
                    <div className="mt-0.5 text-[0.66rem] font-semibold leading-snug text-slate-400">
                      {type === 'BOMB_UP' && '+1 bomb at once (max 6)'}
                      {type === 'FIRE_UP' && '+1 blast range (max 7)'}
                      {type === 'SPEED_UP' && '+15% speed (max 1.8×)'}
                      {type === 'KICK' && 'Kick bombs across the floor'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel-soft flex items-start gap-3 p-4">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-500/15 text-rose-300">
              <ShieldIcon className="h-5 w-5" />
            </span>
            <p className="text-xs font-semibold leading-relaxed text-slate-300">
              <span className="font-extrabold text-rose-200">Sudden Death at 0:30.</span> Steel blocks
              crash down in a clockwise inward spiral every 1.5 seconds, crushing anything beneath them.
            </p>
          </div>
        </aside>
      </section>

      <footer className="mt-auto pt-8 text-center text-[0.68rem] font-bold uppercase tracking-[0.16em] text-slate-500">
        15×13 arena · 20 Hz server-authoritative netcode · 60 FPS canvas · zero-asset audio
      </footer>
    </main>
  );
}
