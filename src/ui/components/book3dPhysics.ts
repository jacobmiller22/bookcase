export type Book3DPose = 'cover' | 'angled' | 'spine' | 'back' | 'pages';

export const BOOK_3D_POSE_ANGLES: Record<Book3DPose, number> = {
  cover: 0,
  angled: 26,
  spine: 88,
  back: 180,
  pages: 272,
};

export const DEFAULT_BOOK_3D_SNAP_POSES: readonly Book3DPose[] = [
  'angled',
  'spine',
  'back',
];

export const DRAG_DEG_PER_PX = 1.45;
export const FLICK_VELOCITY_MULTIPLIER = 1.35;
export const MAX_ANGULAR_VELOCITY = 2600;
export const HIGH_FORCE_FRONT_SNAP_VELOCITY = 750;
export const MAX_ADJUSTED_ANGULAR_VELOCITY = 3000;
export const VELOCITY_SAMPLE_WINDOW_MS = 100;
export const VELOCITY_STALE_THRESHOLD_MS = 90;

export const BASE_COAST_DAMPING = 2.4;
export const SPRING_CAPTURE_RADIUS = 44;
export const SPRING_STIFFNESS = 240;
export const SPRING_DAMPING = 12.4;
export const SPRING_SUBSTEPS = 4;
export const SETTLE_ANGLE_EPSILON = 0.12;
export const SETTLE_VELOCITY_EPSILON = 1.2;
export const MAX_FRAME_DT_SEC = 0.05;

export interface PointerAngleSample {
  readonly angle: number;
  readonly timeMs: number;
}

export type Book3DPhysicsMode = 'coast' | 'spring';

export interface Book3DPhysicsState {
  readonly mode: Book3DPhysicsMode;
  readonly angle: number;
  readonly velocity: number;
  readonly targetAngle: number;
  readonly targetPose: Book3DPose;
  readonly coastDamping: number;
  readonly handoffSpeed: number;
  readonly approachDirection: number;
  readonly done: boolean;
}

export function normalizeAngle360(angle: number): number {
  const mod = ((angle % 360) + 360) % 360;
  return mod === 360 ? 0 : mod;
}

export function nearestEquivalentAngle(
  current: number,
  targetDeg: number,
): number {
  const currNorm = normalizeAngle360(current);
  const targetNorm = normalizeAngle360(targetDeg);
  let delta = targetNorm - currNorm;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return current + delta;
}

export function classifyPoseFromAngle(angle: number): Book3DPose {
  const a = normalizeAngle360(angle);
  if (a >= 55 && a < 130) return 'spine';
  if (a >= 130 && a < 230) return 'back';
  if (a >= 230 && a < 310) return 'pages';
  return 'angled';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function recordPointerSample(
  samples: readonly PointerAngleSample[],
  angle: number,
  timeMs: number,
): PointerAngleSample[] {
  const next = [...samples, { angle, timeMs }];
  const cutoff = timeMs - VELOCITY_SAMPLE_WINDOW_MS;
  const recent = next.filter((s) => s.timeMs >= cutoff);
  if (recent.length >= 2) {
    return recent;
  }
  return next.slice(-2);
}

export function computeReleaseVelocity(
  samples: readonly PointerAngleSample[],
  releaseTimeMs: number,
): number {
  if (samples.length < 2) return 0;

  const latest = samples[samples.length - 1];
  if (!latest || releaseTimeMs - latest.timeMs > VELOCITY_STALE_THRESHOLD_MS) {
    return 0;
  }

  const windowStart = latest.timeMs - VELOCITY_SAMPLE_WINDOW_MS;
  const inWindow = samples.filter((s) => s.timeMs >= windowStart);
  const earliest = inWindow.length >= 2 ? inWindow[0] : samples[samples.length - 2];
  if (!earliest) return 0;

  const dtSec = (latest.timeMs - earliest.timeMs) / 1000;
  if (dtSec <= 0) return 0;

  const rawVelocity = (latest.angle - earliest.angle) / dtSec;
  return clamp(
    rawVelocity * FLICK_VELOCITY_MULTIPLIER,
    -MAX_ANGULAR_VELOCITY,
    MAX_ANGULAR_VELOCITY,
  );
}

export function findNearestSnapTarget(
  projectedAngle: number,
  snapPoses: readonly Book3DPose[] = DEFAULT_BOOK_3D_SNAP_POSES,
): { pose: Book3DPose; targetAngle: number } {
  const poses =
    snapPoses.length > 0 ? snapPoses : DEFAULT_BOOK_3D_SNAP_POSES;
  const baseTurns = Math.floor(projectedAngle / 360);

  let bestPose: Book3DPose = poses[0] ?? 'angled';
  let bestTarget = baseTurns * 360 + BOOK_3D_POSE_ANGLES[bestPose];
  let bestDist = Infinity;

  for (let turn = baseTurns - 1; turn <= baseTurns + 1; turn++) {
    for (const pose of poses) {
      const candidate = turn * 360 + BOOK_3D_POSE_ANGLES[pose];
      const dist = Math.abs(candidate - projectedAngle);
      if (dist < bestDist) {
        bestDist = dist;
        bestPose = pose;
        bestTarget = candidate;
      }
    }
  }

  return { pose: bestPose, targetAngle: bestTarget };
}

export function resolveFrontSnapPose(
  snapPoses: readonly Book3DPose[] = DEFAULT_BOOK_3D_SNAP_POSES,
): Book3DPose {
  if (snapPoses.includes('angled')) return 'angled';
  if (snapPoses.includes('cover')) return 'cover';
  return snapPoses[0] ?? 'angled';
}

export function computeHighForceFrontTarget(
  startAngle: number,
  releaseVelocity: number,
  frontPose: Book3DPose,
): {
  targetPose: Book3DPose;
  targetAngle: number;
  adjustedVelocity: number;
  handoffSpeed: number;
} {
  const dir = Math.sign(releaseVelocity) || 1;
  const absV = Math.abs(releaseVelocity);
  const handoffSpeed = Math.min(360, Math.max(190, absV * 0.24));
  const naturalDist =
    SPRING_CAPTURE_RADIUS +
    Math.max(0, absV - handoffSpeed) / BASE_COAST_DAMPING;
  const naturalEnd = startAngle + dir * naturalDist;
  const frontDeg = BOOK_3D_POSE_ANGLES[frontPose];
  const minForwardDist = SPRING_CAPTURE_RADIUS + 40;
  const baseTurn = Math.floor(naturalEnd / 360);

  let bestTarget: number | null = null;
  let bestVelDiff = Infinity;
  let bestAdjustedVelocity = releaseVelocity;

  for (let turn = baseTurn - 2; turn <= baseTurn + 2; turn++) {
    const candidate = turn * 360 + frontDeg;
    if (
      dir > 0
        ? candidate < startAngle + minForwardDist
        : candidate > startAngle - minForwardDist
    ) {
      continue;
    }
    const coastDist = Math.abs(candidate - startAngle) - SPRING_CAPTURE_RADIUS;
    const reqAbsV = handoffSpeed + coastDist * BASE_COAST_DAMPING;
    if (reqAbsV > MAX_ADJUSTED_ANGULAR_VELOCITY && bestTarget !== null) {
      continue;
    }
    const diff = Math.abs(reqAbsV - absV);
    if (diff < bestVelDiff) {
      bestVelDiff = diff;
      bestTarget = candidate;
      bestAdjustedVelocity = dir * reqAbsV;
    }
  }

  const fallbackTarget =
    startAngle + dir * Math.max(minForwardDist, naturalDist);
  const targetAngle = bestTarget ?? fallbackTarget;

  return {
    targetPose: frontPose,
    targetAngle,
    adjustedVelocity: bestAdjustedVelocity,
    handoffSpeed,
  };
}

export function createSwipePhysicsAnimation(
  startAngle: number,
  releaseVelocity: number,
  snapPoses: readonly Book3DPose[] = DEFAULT_BOOK_3D_SNAP_POSES,
): Book3DPhysicsState {
  const poses =
    snapPoses.length > 0 ? snapPoses : DEFAULT_BOOK_3D_SNAP_POSES;

  if (Math.abs(releaseVelocity) >= HIGH_FORCE_FRONT_SNAP_VELOCITY) {
    const frontPose = resolveFrontSnapPose(poses);
    const { targetPose, targetAngle, adjustedVelocity, handoffSpeed } =
      computeHighForceFrontTarget(startAngle, releaseVelocity, frontPose);

    return {
      mode: 'coast',
      angle: startAngle,
      velocity: adjustedVelocity,
      targetAngle,
      targetPose,
      coastDamping: BASE_COAST_DAMPING,
      handoffSpeed,
      approachDirection:
        Math.sign(targetAngle - startAngle) ||
        Math.sign(adjustedVelocity) ||
        1,
      done: false,
    };
  }

  const projectedAngle = startAngle + releaseVelocity / BASE_COAST_DAMPING;
  const { pose: targetPose, targetAngle } = findNearestSnapTarget(
    projectedAngle,
    poses,
  );
  const totalDelta = targetAngle - startAngle;
  const absDelta = Math.abs(totalDelta);
  const absVelocity = Math.abs(releaseVelocity);
  const sameDirection =
    releaseVelocity !== 0 && Math.sign(totalDelta) === Math.sign(releaseVelocity);
  const handoffSpeed = Math.min(360, Math.max(190, absVelocity * 0.24));

  const shouldCoast =
    sameDirection &&
    absDelta > SPRING_CAPTURE_RADIUS &&
    absVelocity > handoffSpeed + 40;

  const coastDamping = shouldCoast
    ? clamp(
        (absVelocity - handoffSpeed) / (absDelta - SPRING_CAPTURE_RADIUS),
        1.2,
        6.0,
      )
    : BASE_COAST_DAMPING;

  return {
    mode: shouldCoast ? 'coast' : 'spring',
    angle: startAngle,
    velocity: releaseVelocity,
    targetAngle,
    targetPose,
    coastDamping,
    handoffSpeed,
    approachDirection: Math.sign(totalDelta) || Math.sign(releaseVelocity) || 1,
    done: false,
  };
}

export function createSpringPhysicsAnimation(
  startAngle: number,
  initialVelocity: number,
  targetPose: Book3DPose,
  targetAngle: number,
): Book3DPhysicsState {
  const delta = targetAngle - startAngle;
  return {
    mode: 'spring',
    angle: startAngle,
    velocity: initialVelocity,
    targetAngle,
    targetPose,
    coastDamping: BASE_COAST_DAMPING,
    handoffSpeed: 0,
    approachDirection: Math.sign(delta) || Math.sign(initialVelocity) || 1,
    done: false,
  };
}

export function stepBook3DPhysics(
  state: Book3DPhysicsState,
  dtSec: number,
): Book3DPhysicsState {
  if (state.done) return state;
  const dt = clamp(dtSec, 0, MAX_FRAME_DT_SEC);
  if (dt === 0) return state;

  if (state.mode === 'coast') {
    const decay = Math.exp(-state.coastDamping * dt);
    const nextAngle =
      state.angle + (state.velocity * (1 - decay)) / state.coastDamping;
    const nextVelocity = state.velocity * decay;
    const remaining = state.targetAngle - nextAngle;
    const passedTarget = remaining * state.approachDirection <= 0;

    if (
      Math.abs(remaining) <= SPRING_CAPTURE_RADIUS ||
      Math.abs(nextVelocity) <= state.handoffSpeed ||
      passedTarget
    ) {
      return {
        ...state,
        mode: 'spring',
        angle: nextAngle,
        velocity: nextVelocity,
      };
    }

    return {
      ...state,
      angle: nextAngle,
      velocity: nextVelocity,
    };
  }

  let angle = state.angle;
  let velocity = state.velocity;
  const subDt = dt / SPRING_SUBSTEPS;

  for (let i = 0; i < SPRING_SUBSTEPS; i++) {
    const accel =
      -SPRING_STIFFNESS * (angle - state.targetAngle) -
      SPRING_DAMPING * velocity;
    velocity += accel * subDt;
    angle += velocity * subDt;
  }

  if (
    Math.abs(angle - state.targetAngle) < SETTLE_ANGLE_EPSILON &&
    Math.abs(velocity) < SETTLE_VELOCITY_EPSILON
  ) {
    return {
      ...state,
      angle: state.targetAngle,
      velocity: 0,
      done: true,
    };
  }

  return {
    ...state,
    angle,
    velocity,
  };
}
