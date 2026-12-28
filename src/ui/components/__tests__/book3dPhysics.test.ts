import { describe, expect, it } from 'vitest';
import {
  BASE_COAST_DAMPING,
  BOOK_3D_POSE_ANGLES,
  DEFAULT_BOOK_3D_SNAP_POSES,
  FLICK_VELOCITY_MULTIPLIER,
  HIGH_FORCE_FRONT_SNAP_VELOCITY,
  MAX_ANGULAR_VELOCITY,
  VELOCITY_STALE_THRESHOLD_MS,
  computeReleaseVelocity,
  createSwipePhysicsAnimation,
  findNearestSnapTarget,
  normalizeAngle360,
  recordPointerSample,
  stepBook3DPhysics,
  type Book3DPhysicsState,
  type PointerAngleSample,
} from '../book3dPhysics';

function simulateUntilSettled(
  initial: Book3DPhysicsState,
  dtSec = 1 / 60,
  maxSteps = 400,
) {
  let state = initial;
  const angles: number[] = [state.angle];
  const modes: string[] = [state.mode];

  for (let i = 0; i < maxSteps && !state.done; i++) {
    state = stepBook3DPhysics(state, dtSec);
    angles.push(state.angle);
    modes.push(state.mode);
  }

  return { state, angles, modes };
}

describe('book3dPhysics', () => {
  describe('computeReleaseVelocity', () => {
    it('computes boosted positive and negative angular velocity from recent samples', () => {
      let samples: PointerAngleSample[] = [];
      samples = recordPointerSample(samples, 26, 100);
      samples = recordPointerSample(samples, 56, 120);
      samples = recordPointerSample(samples, 116, 150);

      // (116 - 26) / 0.05s = 1800 deg/s * FLICK_VELOCITY_MULTIPLIER
      const vel = computeReleaseVelocity(samples, 155);
      expect(vel).toBeCloseTo(1800 * FLICK_VELOCITY_MULTIPLIER, 5);

      let leftSamples: PointerAngleSample[] = [];
      leftSamples = recordPointerSample(leftSamples, 180, 200);
      leftSamples = recordPointerSample(leftSamples, 120, 250);
      const leftVel = computeReleaseVelocity(leftSamples, 255);
      expect(leftVel).toBeCloseTo(-1200 * FLICK_VELOCITY_MULTIPLIER, 5);
    });

    it('clamps extreme velocity to MAX_ANGULAR_VELOCITY', () => {
      const samples: PointerAngleSample[] = [
        { angle: 0, timeMs: 100 },
        { angle: 500, timeMs: 110 },
      ];
      expect(computeReleaseVelocity(samples, 112)).toBe(MAX_ANGULAR_VELOCITY);

      const negSamples: PointerAngleSample[] = [
        { angle: 500, timeMs: 100 },
        { angle: 0, timeMs: 110 },
      ];
      expect(computeReleaseVelocity(negSamples, 112)).toBe(
        -MAX_ANGULAR_VELOCITY,
      );
    });

    it('returns 0 when pointer paused before lift, has <2 samples, or zero dt', () => {
      const samples: PointerAngleSample[] = [
        { angle: 26, timeMs: 100 },
        { angle: 126, timeMs: 140 },
      ];
      expect(
        computeReleaseVelocity(samples, 140 + VELOCITY_STALE_THRESHOLD_MS + 1),
      ).toBe(0);
      expect(computeReleaseVelocity([{ angle: 26, timeMs: 100 }], 110)).toBe(0);
      expect(
        computeReleaseVelocity(
          [
            { angle: 26, timeMs: 100 },
            { angle: 50, timeMs: 100 },
          ],
          105,
        ),
      ).toBe(0);
    });
  });

  describe('findNearestSnapTarget', () => {
    it('snaps to the 3 default presets (26, 88, 180) across wrap-around and multi-turn angles', () => {
      expect(DEFAULT_BOOK_3D_SNAP_POSES).toEqual(['angled', 'spine', 'back']);

      expect(findNearestSnapTarget(40)).toEqual({
        pose: 'angled',
        targetAngle: 26,
      });
      expect(findNearestSnapTarget(95)).toEqual({
        pose: 'spine',
        targetAngle: 88,
      });
      expect(findNearestSnapTarget(210)).toEqual({
        pose: 'back',
        targetAngle: 180,
      });
      expect(findNearestSnapTarget(260)).toEqual({
        pose: 'back',
        targetAngle: 180,
      });
      // 350 is 36 deg away from 386 (angled on next turn)
      expect(findNearestSnapTarget(350)).toEqual({
        pose: 'angled',
        targetAngle: 386,
      });
      expect(findNearestSnapTarget(-20)).toEqual({
        pose: 'angled',
        targetAngle: 26,
      });
      expect(findNearestSnapTarget(750)).toEqual({
        pose: 'angled',
        targetAngle: 746,
      });
    });

    it('supports custom 1- or 2-preset lists', () => {
      expect(findNearestSnapTarget(120, ['angled'])).toEqual({
        pose: 'angled',
        targetAngle: 26,
      });
      expect(findNearestSnapTarget(120, ['angled', 'back'])).toEqual({
        pose: 'back',
        targetAngle: 180,
      });
    });
  });

  describe('createSwipePhysicsAnimation & stepBook3DPhysics', () => {
    it('snaps a zero-velocity drop directly via spring with wobble overshoot and settles cleanly', () => {
      const initial = createSwipePhysicsAnimation(140, 0);
      expect(initial.mode).toBe('spring');
      expect(initial.targetPose).toBe('back');
      expect(initial.targetAngle).toBe(180);

      const { state, angles } = simulateUntilSettled(initial);
      expect(state.done).toBe(true);
      expect(state.angle).toBe(180);
      expect(state.velocity).toBe(0);
      // Should overshoot 180 before settling back (snap-wobble)
      const maxAngle = Math.max(...angles);
      expect(maxAngle).toBeGreaterThan(184);
    });

    it('coasts on a brisk positive flick (>360deg), adjusts force to land on front (angled), wobbles, and settles', () => {
      const initial = createSwipePhysicsAnimation(26, 1500);
      expect(initial.mode).toBe('coast');
      expect(initial.coastDamping).toBe(BASE_COAST_DAMPING);
      expect(initial.targetPose).toBe('angled');
      expect(initial.targetAngle - 26).toBeGreaterThanOrEqual(360);

      const { state, angles, modes } = simulateUntilSettled(initial);
      expect(state.done).toBe(true);
      expect(modes).toContain('coast');
      expect(modes).toContain('spring');

      const settledNorm = Math.round(normalizeAngle360(state.angle));
      expect(settledNorm).toBe(BOOK_3D_POSE_ANGLES.angled);

      // Overshoots targetAngle before settling back
      const maxOvershoot = Math.max(...angles) - state.targetAngle;
      expect(maxOvershoot).toBeGreaterThan(4);
      expect(state.angle).toBe(state.targetAngle);
    });

    it('coasts negatively on a brisk left flick, adjusts force to land on front (angled), and settles', () => {
      const initial = createSwipePhysicsAnimation(88, -1400);
      expect(initial.mode).toBe('coast');
      expect(initial.coastDamping).toBe(BASE_COAST_DAMPING);
      expect(initial.targetPose).toBe('angled');
      expect(initial.targetAngle).toBeLessThan(-200);

      const { state, angles } = simulateUntilSettled(initial);
      expect(state.done).toBe(true);
      expect(state.angle).toBe(state.targetAngle);
      expect(Math.round(normalizeAngle360(state.angle))).toBe(
        BOOK_3D_POSE_ANGLES.angled,
      );
      expect(Math.min(...angles)).toBeLessThan(state.targetAngle - 4);
    });

    it('adjusts force so every high-force swipe (>= threshold) from any start pose lands on front', () => {
      const startAngles = [26, 88, 180];
      const velocities = [
        HIGH_FORCE_FRONT_SNAP_VELOCITY,
        950,
        1200,
        1900,
        2600,
        -HIGH_FORCE_FRONT_SNAP_VELOCITY,
        -1200,
        -2200,
      ];

      for (const startAngle of startAngles) {
        for (const v of velocities) {
          const initial = createSwipePhysicsAnimation(startAngle, v);
          expect(initial.mode).toBe('coast');
          expect(initial.coastDamping).toBe(BASE_COAST_DAMPING);
          expect(initial.targetPose).toBe('angled');

          const { state, angles } = simulateUntilSettled(initial);
          expect(state.done).toBe(true);
          expect(Math.round(normalizeAngle360(state.angle))).toBe(
            BOOK_3D_POSE_ANGLES.angled,
          );
          const maxOvershoot =
            v > 0
              ? Math.max(...angles) - state.targetAngle
              : state.targetAngle - Math.min(...angles);
          expect(maxOvershoot).toBeGreaterThan(3);
        }
      }
    });

    it('continues snapping to front, spine, or back for below-threshold swipes', () => {
      const spineDrop = simulateUntilSettled(
        createSwipePhysicsAnimation(70, 120),
      );
      expect(spineDrop.state.targetPose).toBe('spine');
      expect(Math.round(normalizeAngle360(spineDrop.state.angle))).toBe(
        BOOK_3D_POSE_ANGLES.spine,
      );

      const backFlick = simulateUntilSettled(
        createSwipePhysicsAnimation(88, 220),
      );
      expect(backFlick.state.targetPose).toBe('back');
      expect(Math.round(normalizeAngle360(backFlick.state.angle))).toBe(
        BOOK_3D_POSE_ANGLES.back,
      );

      const frontFlick = simulateUntilSettled(
        createSwipePhysicsAnimation(180, 480),
      );
      expect(frontFlick.state.targetPose).toBe('angled');
      expect(Math.round(normalizeAngle360(frontFlick.state.angle))).toBe(
        BOOK_3D_POSE_ANGLES.angled,
      );
    });

    it('clamps large frame dt to preserve solver stability', () => {
      const initial = createSwipePhysicsAnimation(45, 0);
      const stepped = stepBook3DPhysics(initial, 0.5);
      expect(Number.isFinite(stepped.angle)).toBe(true);
      expect(Number.isFinite(stepped.velocity)).toBe(true);
      expect(Math.abs(stepped.angle - 45)).toBeLessThan(100);
    });
  });
});
