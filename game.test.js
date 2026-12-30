import assert from 'node:assert/strict';
import test from 'node:test';
import { bank, normalize, sample, scores, start, publicBoard } from './game.js';

test('revealing remaining answers after an award preserves the awarded score', () => {
  const session = start(sample);
  const state = session.rounds[0];
  state.revealed = [0];
  state.awardedPoints = bank(session);
  state.winner = 0;
  state.revealed = session.config.rounds[0].answers.map((_, i) => i);
  assert.deepEqual(scores(session), [state.awardedPoints, 0]);
  assert.ok(bank(session) > state.awardedPoints);
});

test('classic reveals update the multiplied bank and awarded score', () => {
  const session = start(sample);
  session.index = 1;
  session.adjustments[1] = 4;
  const state = session.rounds[1];
  state.revealed = [0, 1];
  assert.equal(bank(session), 126);
  assert.deepEqual(scores(session), [0, 4]);
  state.winner = 0;
  assert.deepEqual(scores(session), [126, 4]);
  state.revealed = [0];
  assert.deepEqual(scores(session), [70, 4]);
  state.winner = 1;
  assert.deepEqual(scores(session), [0, 74]);
  state.winner = null;
  assert.deepEqual(scores(session), [0, 4]);
});

test('reverse mode banks all listed points when the question is revealed', () => {
  const session = start(sample);
  session.index = 2;
  session.rounds[0].revealed = [0];
  session.rounds[0].winner = 0;
  session.rounds[2].winner = 1;
  assert.equal(bank(session), 0);
  session.rounds[2].question = true;
  assert.equal(bank(session), 300);
  assert.deepEqual(scores(session), [32, 300]);
  assert.deepEqual(scores(start(session.config)), [0, 0]);
});

test('JSON round trips and malformed rounds are rejected', () => {
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(sample))), sample);
  assert.throws(() => normalize({ rounds: [] }), /1–100 rounds/);
  assert.throws(() => normalize({ rounds: [{ answers: [] }] }), /1–12 answers/);
  const config = structuredClone(sample);
  config.background = 'https://example.com/image.png';
  config.rounds[0].multiplier = 0;
  config.rounds[0].answers[0].points = -1;
  const validated = normalize(config);
  assert.equal(validated.background, '');
  assert.equal(validated.rounds[0].multiplier, 1);
  assert.equal(validated.rounds[0].answers[0].points, 0);
});

test('shared board omits secrets, hidden answers and other rounds', async () => {
  const { publicBoard } = await import('./game.js');
  const session = start(structuredClone(sample));
  session.config.sounds.correct = 'private sound';
  session.rounds[0].revealed = [0];
  session.rounds[0].winner = 1;
  const view = publicBoard(session);
  assert.deepEqual(scores(view), [0, 32]);
  assert.equal(view.config.rounds.length, 1);
  assert.equal(view.config.rounds[0].answers[1].text, '');
  assert.equal(view.config.sounds, undefined);
  session.index = 2;
  assert.equal(publicBoard(session).config.rounds[0].question, '');
  session.rounds[2].question = true;
  assert.equal(publicBoard(session).config.rounds[0].question, sample.rounds[2].question);
});

test('each team keeps its round strikes when the host switches teams', async () => {
  const { selectStrikeTeam } = await import('./game.js');
  const session = start(sample);
  const round = session.rounds[0];
  round.strikes = 2;
  selectStrikeTeam(round, 1);
  assert.equal(round.strikes, 0);
  round.strikes = 3;
  assert.equal(publicBoard(session).rounds[0].activeTeam, 1);
  assert.deepEqual(publicBoard(session).rounds[0].teamStrikes, [2, 3]);
  selectStrikeTeam(round, 0);
  assert.equal(round.strikes, 2);
  selectStrikeTeam(round, 1);
  assert.equal(round.strikes, 3);
  assert.equal(session.rounds[1].strikes, 0);
});

test('navigation leaves final results and clears celebrations within round bounds', async () => {
  const { moveRound } = await import('./game.js');
  const session = start(sample);
  session.index = sample.rounds.length - 1;
  session.finished = true;
  session.roundResult = { team: 0, round: 3, points: 100 };
  session.celebration = { id: 'final', time: Date.now() };
  assert.equal(moveRound(session, 1), false);
  assert.equal(session.finished, true);
  assert.equal(moveRound(session, -1), true);
  assert.equal(session.index, 1);
  assert.equal(session.finished, false);
  assert.equal(session.roundResult, null);
  assert.equal(session.celebration, null);
  assert.equal(moveRound(session, 1), true);
  assert.equal(session.finished, false);
  session.index = 0;
  assert.equal(moveRound(session, -1), false);
  assert.equal(session.index, 0);
});

test('playing again keeps configuration and clears all game progress', () => {
  const old = start(structuredClone(sample));
  old.started = true;
  old.finished = true;
  old.index = 2;
  old.adjustments = [10, -5];
  old.roundResult = { team: 0 };
  old.celebration = { id: 'last' };
  old.rounds[0] = { revealed: [0, 1], strikes: 2, teamStrikes: [2, 1], activeTeam: 0, question: true, winner: 1 };
  const replay = start(old.config, old.preferences);
  assert.equal(replay.config, old.config);
  assert.equal(replay.started, false);
  assert.equal(replay.finished, false);
  assert.equal(replay.index, 0);
  assert.deepEqual(scores(replay), [0, 0]);
  assert.equal(replay.roundResult, undefined);
  assert.equal(replay.celebration, null);
  assert.ok(replay.rounds.every(round => round.strikes === 0 && round.winner === null && !round.question && !round.revealed.length));
});
