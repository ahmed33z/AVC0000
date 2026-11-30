import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canStartRoomMatch,
  createRoomState,
  getCharacterSlotSnapshots,
  joinRoomState,
  leaveRoomState,
  returnRoomToLobby,
  selectRoomCharacter,
  STAGE_CHARACTER_ORDER,
  STAGE_CHARACTER_PROFILES,
  startRoomMatch,
} from './lobbyState';

test('5-character stage places Orange in center, Red & Green on left, Blue & Yellow on right', () => {
  assert.deepEqual(STAGE_CHARACTER_ORDER, ['red', 'green', 'orange', 'blue', 'yellow']);
  assert.equal(STAGE_CHARACTER_PROFILES.red.side, 'left');
  assert.equal(STAGE_CHARACTER_PROFILES.green.side, 'left');
  assert.equal(STAGE_CHARACTER_PROFILES.orange.side, 'center');
  assert.equal(STAGE_CHARACTER_PROFILES.blue.side, 'right');
  assert.equal(STAGE_CHARACTER_PROFILES.yellow.side, 'right');
  assert.equal(STAGE_CHARACTER_PROFILES.orange.headStyle, 'hollow');
});

test('Unselected characters stay dimmed/back, selected character receives spotlight & steps forward, and switching restores previous character', () => {
  const room = createRoomState('AB12', 'online', 'host-1', 'Host');

  // Initially all 5 characters are unselected, dimmed, and stepped back
  let slots = getCharacterSlotSnapshots(room);
  assert.equal(slots.length, 5);
  for (const slot of slots) {
    assert.equal(slot.selected, false);
    assert.equal(slot.spotlightOn, false);
    assert.equal(slot.steppedForward, false);
    assert.equal(slot.dimmed, true);
  }

  // Host selects Orange -> spotlight shines on Orange and Orange steps forward
  const selOrange = selectRoomCharacter(room, 'host-1', 'orange');
  assert.equal(selOrange.ok, true);
  slots = getCharacterSlotSnapshots(room);
  const orangeAfterPick = slots.find((s) => s.id === 'orange')!;
  assert.equal(orangeAfterPick.selected, true);
  assert.equal(orangeAfterPick.spotlightOn, true);
  assert.equal(orangeAfterPick.steppedForward, true);
  assert.equal(orangeAfterPick.dimmed, false);
  assert.equal(orangeAfterPick.ownerClientId, 'host-1');

  for (const other of slots.filter((s) => s.id !== 'orange')) {
    assert.equal(other.selected, false);
    assert.equal(other.spotlightOn, false);
    assert.equal(other.steppedForward, false);
    assert.equal(other.dimmed, true);
  }

  // Host switches from Orange to Blue -> Orange steps back & dims, Blue receives spotlight & steps forward
  const selBlue = selectRoomCharacter(room, 'host-1', 'blue');
  assert.equal(selBlue.ok, true);
  slots = getCharacterSlotSnapshots(room);
  const orangeAfterSwitch = slots.find((s) => s.id === 'orange')!;
  const blueAfterSwitch = slots.find((s) => s.id === 'blue')!;

  assert.equal(orangeAfterSwitch.selected, false);
  assert.equal(orangeAfterSwitch.spotlightOn, false);
  assert.equal(orangeAfterSwitch.steppedForward, false);
  assert.equal(orangeAfterSwitch.dimmed, true);
  assert.equal(orangeAfterSwitch.ownerClientId, null);

  assert.equal(blueAfterSwitch.selected, true);
  assert.equal(blueAfterSwitch.spotlightOn, true);
  assert.equal(blueAfterSwitch.steppedForward, true);
  assert.equal(blueAfterSwitch.dimmed, false);
  assert.equal(blueAfterSwitch.ownerClientId, 'host-1');
});

test('Joining room preserves existing player selections, prevents stealing taken characters, and frees slot on leave', () => {
  const room = createRoomState('LAN9', 'lan', 'host-1', 'Host');
  assert.equal(selectRoomCharacter(room, 'host-1', 'green').ok, true);

  // Guest joins room and sees green already lit/stepped forward
  assert.equal(joinRoomState(room, 'guest-2', 'Guest').ok, true);
  let slots = getCharacterSlotSnapshots(room);
  assert.equal(slots.find((s) => s.id === 'green')?.selected, true);
  assert.equal(slots.find((s) => s.id === 'green')?.ownerClientId, 'host-1');

  // Guest cannot steal green
  const steal = selectRoomCharacter(room, 'guest-2', 'green');
  assert.equal(steal.ok, false);

  // Guest selects yellow
  assert.equal(selectRoomCharacter(room, 'guest-2', 'yellow').ok, true);
  slots = getCharacterSlotSnapshots(room);
  assert.equal(slots.find((s) => s.id === 'green')?.spotlightOn, true);
  assert.equal(slots.find((s) => s.id === 'yellow')?.spotlightOn, true);
  assert.equal(slots.find((s) => s.id === 'orange')?.dimmed, true);

  // Guest leaves -> yellow returns to dimmed/unselected, host stays on green
  const left = leaveRoomState(room, 'guest-2');
  assert.equal(left.empty, false);
  slots = getCharacterSlotSnapshots(room);
  assert.equal(slots.find((s) => s.id === 'yellow')?.selected, false);
  assert.equal(slots.find((s) => s.id === 'yellow')?.dimmed, true);
  assert.equal(slots.find((s) => s.id === 'green')?.selected, true);
});

test('Match start requires host with selected character and transitions room phase cleanly', () => {
  const room = createRoomState('PLAY', 'online', 'host-1', 'Host');
  assert.equal(joinRoomState(room, 'guest-2', 'Guest').ok, true);

  // Host has no character yet -> cannot start
  assert.equal(canStartRoomMatch(room, 'host-1').ok, false);
  // Guest cannot start even if guest selects a character
  assert.equal(selectRoomCharacter(room, 'guest-2', 'red').ok, true);
  assert.equal(canStartRoomMatch(room, 'guest-2').ok, false);

  // Host selects orange -> host can start match
  assert.equal(selectRoomCharacter(room, 'host-1', 'orange').ok, true);
  assert.equal(startRoomMatch(room, 'host-1').ok, true);
  assert.equal(room.phase, 'playing');

  // Cannot switch character mid-match
  assert.equal(selectRoomCharacter(room, 'host-1', 'blue').ok, false);

  // Host returns room to lobby
  assert.equal(returnRoomToLobby(room, 'host-1').ok, true);
  assert.equal(room.phase, 'lobby');
});
