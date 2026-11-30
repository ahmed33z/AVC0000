import type { RemoteActorPoseSync } from '../net/roomClient';
import type { Stickman } from './types';

export function extractActorPoseSync(st: Stickman): RemoteActorPoseSync {
  const vx = st.points.pelvis.x - st.points.pelvis.prevX;
  const vy = st.points.pelvis.y - st.points.pelvis.prevY;
  return {
    x: Math.round(st.points.pelvis.x * 10) / 10,
    y: Math.round(st.points.pelvis.y * 10) / 10,
    vx: Math.round(vx * 100) / 100,
    vy: Math.round(vy * 100) / 100,
    facing: st.facing,
    grounded: st.grounded,
    hp: st.hp,
    attackTimer: st.attackTimer,
    swordSwingTimer: st.swordSwingTimer,
    hasSword: st.hasSword,
    dashTimer: st.dashTimer,
    wallClingSide: st.wallClingSide,
  };
}

export function applyRemoteActorPoseSync(st: Stickman, sync: RemoteActorPoseSync): void {
  const dx = sync.x - st.points.pelvis.x;
  const dy = sync.y - st.points.pelvis.y;
  const blend = Math.hypot(dx, dy) > 120 ? 1 : 0.45;
  const shiftX = dx * blend;
  const shiftY = dy * blend;

  const keys = Object.keys(st.points) as Array<keyof typeof st.points>;
  for (const k of keys) {
    st.points[k].x += shiftX;
    st.points[k].y += shiftY;
    st.points[k].prevX = st.points[k].x - sync.vx;
    st.points[k].prevY = st.points[k].y - sync.vy;
  }

  st.facing = sync.facing;
  st.grounded = sync.grounded;
  st.hp = sync.hp;
  st.attackTimer = sync.attackTimer;
  st.swordSwingTimer = sync.swordSwingTimer;
  st.hasSword = sync.hasSword;
  st.dashTimer = sync.dashTimer;
  st.wallClingSide = sync.wallClingSide;
}
