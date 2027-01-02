/**
 * Shared Deterministic Physics Step
 * Used IDENTICALLY by both the Validator / Sim Bot (Layer 5)
 * and the live canvas renderer in GeometryDashModal.tsx.
 */
import {
  aabbOverlap,
  GameMode,
  getBlockBox,
  getPadBox,
  getPlayerHazardBox,
  getPlayerSolidBox,
  getSpikeKillbox,
  LevelObject,
  PHYSICS,
  PLAYFIELD_HEIGHT,
  PLAYER_SIZE,
  SPEED_PX_PER_SEC,
  SpeedMultiplier,
  TILE_SIZE,
} from './contracts';

export interface PlayerSimState {
  x: number;
  y: number; // world y up from floor (0 = floor)
  vy: number;
  angle: number;
  mode: GameMode;
  speed: SpeedMultiplier;
  gravDir: 1 | -1; // 1 = normal (down), -1 = inverted (up)
  onSurface: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  dead: boolean;
  crashObjectId: string | null;
}

export interface PlayerInput {
  holding: boolean;
  justPressed: boolean;
}

export type SimEvent =
  | { type: 'jump' }
  | { type: 'pad'; color: string; x: number; y: number }
  | { type: 'orb'; color: string; x: number; y: number }
  | { type: 'portal_mode'; mode: GameMode; x: number; y: number }
  | { type: 'portal_speed'; speed: SpeedMultiplier; x: number; y: number }
  | { type: 'crash'; objectId: string; x: number; y: number };

export function createInitialPlayerState(
  x = 0,
  mode: GameMode = 'cube',
  speed: SpeedMultiplier = 1,
): PlayerSimState {
  return {
    x,
    y: 0,
    vy: 0,
    angle: 0,
    mode,
    speed,
    gravDir: 1,
    onSurface: true,
    coyoteTimer: PHYSICS.coyoteTime,
    jumpBufferTimer: 0,
    dead: false,
    crashObjectId: null,
  };
}

/**
 * Advances the player by `dt` seconds along the given nearby level objects.
 * Returns events fired during this step (for particles/HUD in live play).
 */
export function stepPlayer(
  state: PlayerSimState,
  input: PlayerInput,
  dt: number,
  objects: readonly LevelObject[],
  usedIds: Set<string>,
  options?: { advanceX?: boolean; ignoreHazards?: boolean },
): SimEvent[] {
  const events: SimEvent[] = [];
  if (state.dead) return events;

  const advanceX = options?.advanceX ?? true;
  const ignoreHazards = options?.ignoreHazards ?? false;
  const pxSpeed = SPEED_PX_PER_SEC[state.speed];

  if (input.justPressed) {
    state.jumpBufferTimer = PHYSICS.jumpBufferTime;
  } else if (state.jumpBufferTimer > 0) {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }

  // Advance X
  if (advanceX) {
    state.x += pxSpeed * dt;
  }

  // 1) Portal triggers (center-based)
  const pMidX = state.x + PLAYER_SIZE * 0.5;
  for (const obj of objects) {
    if (obj.type !== 'portal_mode' && obj.type !== 'portal_speed') continue;
    if (usedIds.has(obj.id)) continue;
    const ox = obj.x + TILE_SIZE * 0.5;
    if (Math.abs(pMidX - ox) < TILE_SIZE * 0.62) {
      usedIds.add(obj.id);
      if (obj.type === 'portal_mode' && obj.mode) {
        state.mode = obj.mode;
        if (obj.mode === 'ship' || obj.mode === 'ufo' || obj.mode === 'wave') {
          state.gravDir = 1;
        }
        state.vy = Math.max(-240, Math.min(240, state.vy));
        events.push({ type: 'portal_mode', mode: obj.mode, x: pMidX, y: state.y + PLAYER_SIZE * 0.5 });
      } else if (obj.type === 'portal_speed' && obj.speed) {
        state.speed = obj.speed;
        events.push({ type: 'portal_speed', speed: obj.speed, x: pMidX, y: state.y + PLAYER_SIZE * 0.5 });
      }
    }
  }

  // 2) Orbs (checked BEFORE gravity integration so mid-air taps feel instant)
  const pMidY = state.y + PLAYER_SIZE * 0.5;
  for (const obj of objects) {
    if (obj.type !== 'orb_yellow' && obj.type !== 'orb_pink') continue;
    if (usedIds.has(obj.id)) continue;
    const ox = obj.x + TILE_SIZE * 0.5;
    const oy = obj.y + TILE_SIZE * 0.5;
    const dist = Math.hypot(pMidX - ox, pMidY - oy);
    if (dist <= PHYSICS.orbRadius && (input.justPressed || state.jumpBufferTimer > 0)) {
      usedIds.add(obj.id);
      state.jumpBufferTimer = 0;
      const vel = obj.type === 'orb_pink' ? PHYSICS.orbPinkVel : PHYSICS.orbYellowVel;
      state.vy = vel * state.gravDir;
      state.onSurface = false;
      state.coyoteTimer = 0;
      events.push({
        type: 'orb',
        color: obj.type === 'orb_pink' ? '#f472b6' : '#facc15',
        x: ox,
        y: oy,
      });
    }
  }

  // 3) Mode-specific vertical kinematics
  if (state.onSurface) {
    state.coyoteTimer = PHYSICS.coyoteTime;
  } else if (state.coyoteTimer > 0) {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
  }

  if (state.mode === 'cube') {
    if ((state.jumpBufferTimer > 0 || input.holding) && state.coyoteTimer > 0) {
      state.vy = PHYSICS.cubeJumpVel * state.gravDir;
      state.onSurface = false;
      state.jumpBufferTimer = 0;
      state.coyoteTimer = 0;
      events.push({ type: 'jump' });
    }
    state.vy -= PHYSICS.cubeGravity * state.gravDir * dt;
    state.vy = Math.max(-PHYSICS.cubeMaxFallSpeed, Math.min(PHYSICS.cubeMaxFallSpeed, state.vy));
    state.y += state.vy * dt;
    if (!state.onSurface) {
      state.angle += dt * 7.8 * state.gravDir;
    }
  } else if (state.mode === 'ship') {
    state.vy += (input.holding ? PHYSICS.shipThrustAccel : -PHYSICS.shipGravityAccel) * dt;
    state.vy = Math.max(-PHYSICS.shipMaxVy, Math.min(PHYSICS.shipMaxVy, state.vy));
    state.y += state.vy * dt;
    state.onSurface = false;
    const tilt = Math.max(-0.5, Math.min(0.5, -state.vy / 720));
    state.angle += (tilt - state.angle) * Math.min(1, dt * 16);
  } else if (state.mode === 'ball') {
    if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
      state.gravDir = state.gravDir === 1 ? -1 : 1;
      state.vy = PHYSICS.ballFlipKick * state.gravDir;
      state.onSurface = false;
      state.jumpBufferTimer = 0;
      state.coyoteTimer = 0;
      events.push({ type: 'jump' });
    }
    state.vy -= PHYSICS.ballGravity * state.gravDir * dt;
    state.vy = Math.max(-920, Math.min(920, state.vy));
    state.y += state.vy * dt;
    state.angle += dt * 9.5 * state.gravDir;
  } else if (state.mode === 'ufo') {
    if (input.justPressed) {
      state.vy = PHYSICS.ufoJumpVel;
      state.onSurface = false;
      state.jumpBufferTimer = 0;
      events.push({ type: 'jump' });
    }
    state.vy -= PHYSICS.ufoGravity * dt;
    state.vy = Math.max(-PHYSICS.ufoMaxFallSpeed, Math.min(PHYSICS.ufoJumpVel, state.vy));
    state.y += state.vy * dt;
    const tilt = Math.max(-0.32, Math.min(0.32, -state.vy / 1100));
    state.angle += (tilt - state.angle) * Math.min(1, dt * 12);
  } else if (state.mode === 'wave') {
    const waveSpeed = pxSpeed * PHYSICS.waveSlopeRatio;
    state.vy = input.holding ? waveSpeed : -waveSpeed;
    state.y += state.vy * dt;
    state.onSurface = false;
    const targetAng = input.holding ? -Math.PI / 4.8 : Math.PI / 4.8;
    state.angle += (targetAng - state.angle) * Math.min(1, dt * 22);
  }

  // 4) Floor & ceiling boundaries
  let landed = false;
  if (state.y <= 0) {
    state.y = 0;
    if (state.vy < 0) state.vy = 0;
    if (state.mode === 'cube' || state.mode === 'ball' || state.mode === 'ufo') {
      if (state.gravDir === 1 || state.mode === 'ufo') {
        landed = true;
      }
    }
  }
  const maxY = PLAYFIELD_HEIGHT - PLAYER_SIZE;
  if (state.y >= maxY) {
    state.y = maxY;
    if (state.vy > 0) state.vy = 0;
    if ((state.mode === 'cube' || state.mode === 'ball') && state.gravDir === -1) {
      landed = true;
    }
  }

  // 5) Pads & Solid Blocks & Hazards
  const solidBox = getPlayerSolidBox(state.x, state.y);
  const hazardBox = getPlayerHazardBox(state.x, state.y);

  for (const obj of objects) {
    if (obj.x > state.x + PLAYER_SIZE + TILE_SIZE * 1.2 || obj.x + TILE_SIZE < state.x - TILE_SIZE * 0.6) {
      continue;
    }

    if (obj.type === 'pad_yellow') {
      if (!usedIds.has(obj.id) && aabbOverlap(solidBox, getPadBox(obj))) {
        usedIds.add(obj.id);
        state.vy = PHYSICS.padYellowVel * state.gravDir;
        state.onSurface = false;
        state.coyoteTimer = 0;
        events.push({ type: 'pad', color: '#facc15', x: obj.x + TILE_SIZE * 0.5, y: obj.y });
      }
    } else if (obj.type === 'block') {
      const b = getBlockBox(obj);
      if (aabbOverlap(solidBox, b)) {
        // Compute vertical overlap tolerance to allow smooth landing on top/bottom surfaces
        const landedTop = state.vy <= 12 && state.y >= b.top - TILE_SIZE * 0.42;
        const landedBottom = state.vy >= -12 && state.y + PLAYER_SIZE <= b.bottom + TILE_SIZE * 0.42;

        if (state.mode === 'wave') {
          if (!ignoreHazards) {
            state.dead = true;
            state.crashObjectId = obj.id;
            events.push({ type: 'crash', objectId: obj.id, x: state.x, y: state.y });
            return events;
          }
        } else if (state.gravDir === 1 && landedTop) {
          state.y = b.top;
          state.vy = 0;
          landed = true;
        } else if (state.gravDir === -1 && landedBottom) {
          state.y = b.bottom - PLAYER_SIZE;
          state.vy = 0;
          landed = true;
        } else if (state.mode === 'ship' || state.mode === 'ufo') {
          // Gentle slide on horizontal ceiling/floor blocks in flying modes if barely grazing
          if (state.y >= b.top - TILE_SIZE * 0.34) {
            state.y = b.top;
            state.vy = Math.max(0, state.vy);
            landed = state.mode === 'ufo';
          } else if (state.y + PLAYER_SIZE <= b.bottom + TILE_SIZE * 0.34) {
            state.y = b.bottom - PLAYER_SIZE;
            state.vy = Math.min(0, state.vy);
          } else if (!ignoreHazards) {
            state.dead = true;
            state.crashObjectId = obj.id;
            events.push({ type: 'crash', objectId: obj.id, x: state.x, y: state.y });
            return events;
          }
        } else if (!ignoreHazards) {
          state.dead = true;
          state.crashObjectId = obj.id;
          events.push({ type: 'crash', objectId: obj.id, x: state.x, y: state.y });
          return events;
        }
      }
    } else if (obj.type === 'spike' && !ignoreHazards) {
      if (aabbOverlap(hazardBox, getSpikeKillbox(obj))) {
        state.dead = true;
        state.crashObjectId = obj.id;
        events.push({ type: 'crash', objectId: obj.id, x: state.x, y: state.y });
        return events;
      }
    }
  }

  state.onSurface = landed;
  if (landed && (state.mode === 'cube' || state.mode === 'ball')) {
    const snap = Math.round(state.angle / (Math.PI / 2)) * (Math.PI / 2);
    state.angle += (snap - state.angle) * Math.min(1, dt * 22);
  }

  return events;
}
