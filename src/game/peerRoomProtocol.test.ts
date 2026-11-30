import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoomState, startRoomMatch } from './lobbyState.ts';
import {
  buildMatchStartedHostPayload,
  buildRoomStateHostPayload,
  extractRoomCodeFromPeerInput,
  formatRoomPeerId,
  generatePeerRoomCode,
  handlePeerGuestDisconnect,
  handlePeerHostMessage,
  PEER_ID_PREFIX,
} from '../net/peerRoomProtocol.ts';

test('PeerJS room code generation, extraction, and namespaced peer ID formatting work cleanly', () => {
  const code = generatePeerRoomCode(6);
  assert.equal(code.length, 6);
  assert.match(code, /^[A-Z0-9]{6}$/);

  assert.equal(extractRoomCodeFromPeerInput('  k7p4m2 '), 'K7P4M2');
  assert.equal(extractRoomCodeFromPeerInput(`${PEER_ID_PREFIX}ab12cd`), 'AB12CD');
  assert.equal(formatRoomPeerId('k7p4m2'), `${PEER_ID_PREFIX}K7P4M2`);
  assert.equal(formatRoomPeerId(`${PEER_ID_PREFIX}ab12cd`), `${PEER_ID_PREFIX}AB12CD`);
  assert.equal(formatRoomPeerId('   '), '');
});

test('Host handles PeerJS guest join, live character switching, duplicate rejection, and match start broadcast', () => {
  const room = createRoomState('K7P4M2', 'online', 'host-peer', 'Host');

  // Host picks Orange
  const hostPick = handlePeerHostMessage(room, 'host-peer', {
    type: 'peer:select_character',
    character: 'orange',
  });
  assert.equal(hostPick.broadcastState, true);

  // Guest joins via peer:hello
  const hello = handlePeerHostMessage(room, 'guest-peer', {
    type: 'peer:hello',
    clientId: 'guest-peer',
    name: 'Friend',
  });
  assert.equal(hello.broadcastState, true);
  assert.equal(room.players.length, 2);

  // Guest cannot pick already-taken Orange
  const conflict = handlePeerHostMessage(room, 'guest-peer', {
    type: 'peer:select_character',
    character: 'orange',
  });
  assert.equal(conflict.broadcastState, false);
  assert.ok(conflict.errorToSender);

  // Guest picks Blue -> spotlight on Orange and Blue
  const bluePick = handlePeerHostMessage(room, 'guest-peer', {
    type: 'peer:select_character',
    character: 'blue',
  });
  assert.equal(bluePick.broadcastState, true);
  const snap1 = buildRoomStateHostPayload(room);
  assert.equal(snap1.type, 'room:state');
  if (snap1.type === 'room:state') {
    assert.equal(snap1.slots.find((s) => s.id === 'orange')?.spotlightOn, true);
    assert.equal(snap1.slots.find((s) => s.id === 'blue')?.spotlightOn, true);
    assert.equal(snap1.slots.find((s) => s.id === 'green')?.dimmed, true);
  }

  // Guest switches to Green -> Blue steps back & dims, Green lights up
  const switchGreen = handlePeerHostMessage(room, 'guest-peer', {
    type: 'peer:select_character',
    character: 'green',
  });
  assert.equal(switchGreen.broadcastState, true);
  const snap2 = buildRoomStateHostPayload(room);
  if (snap2.type === 'room:state') {
    assert.equal(snap2.slots.find((s) => s.id === 'blue')?.spotlightOn, false);
    assert.equal(snap2.slots.find((s) => s.id === 'blue')?.dimmed, true);
    assert.equal(snap2.slots.find((s) => s.id === 'green')?.spotlightOn, true);
    assert.equal(snap2.slots.find((s) => s.id === 'green')?.steppedForward, true);
  }

  // Host starts match and emits start payload
  const started = startRoomMatch(room, 'host-peer');
  assert.equal(started.ok, true);
  const startPayload = buildMatchStartedHostPayload(room);
  assert.equal(startPayload.type, 'room:match_started');
  if (startPayload.type === 'room:match_started') {
    assert.equal(startPayload.room.phase, 'playing');
  }

  // Guest disconnect removes player cleanly
  assert.equal(handlePeerGuestDisconnect(room, 'guest-peer'), true);
  assert.equal(room.players.length, 1);
});
