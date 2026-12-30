export const bundledAudio = {
  correct: 'assets/audio/family-feud-good-answer.mp3',
  wrong: 'assets/audio/family-feud-wrong-answer-buzzer.mp3',
  intense: 'assets/audio/family-feud-intense.mp3',
  intro: 'assets/audio/family-feud-sound-fx.mp3',
};

export const sample = {
  sounds: {}, title: 'Friendly Feud', logo: '', background: '', accent: '#ffd36e', blue: '#111d49',
  teams: ['Team Gold', 'Team Blue'],
  rounds: [
    { mode: 'classic', multiplier: 1, question: 'Name something people do as soon as they get home.', answers: [
      { text: 'Take off their shoes', points: 32 }, { text: 'Change clothes', points: 24 },
      { text: 'Check their phone', points: 17 }, { text: 'Greet a pet', points: 12 },
      { text: 'Get a snack', points: 9 }, { text: 'Sit on the couch', points: 6 },
    ] },
    { mode: 'classic', multiplier: 2, question: 'What do people bring to an outdoor movie night?', answers: [
      { text: 'A blanket', points: 35 }, { text: 'Popcorn', points: 28 }, { text: 'A folding chair', points: 20 },
      { text: 'Drinks', points: 12 }, { text: 'Bug spray', points: 5 },
    ] },
    { mode: 'reverse', multiplier: 3, question: 'What might you find in a hotel lobby?', answers: [
      { text: 'Front desk', points: 38 }, { text: 'Sofas', points: 26 }, { text: 'Luggage carts', points: 18 },
      { text: 'Brochures', points: 11 }, { text: 'A coffee station', points: 7 },
    ] },
  ],
};

export const newRound = () => ({
  mode: 'classic', multiplier: 1, question: 'Enter your survey question',
  answers: [{ text: 'First answer', points: 0 }],
});

export function normalize(input) {
  if (!input || !Array.isArray(input.rounds) || !input.rounds.length || input.rounds.length > 100) {
    throw new Error('A configuration must contain 1–100 rounds.');
  }
  const label = (value, fallback) => typeof value === 'string' && value.trim() ? value.trim() : fallback;
  const color = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  const asset = (value) => typeof value === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(value) ? value : '';
  return {
    sounds: Object.fromEntries(['correct', 'wrong', 'victory'].filter(
      key => /^data:audio\/(mpeg|wav|x-wav|wave|ogg|mp4);base64,[a-z0-9+/=]+$/i.test(input.sounds?.[key])
    ).map(key => [key, input.sounds[key]])),
    title: label(input.title, sample.title), logo: asset(input.logo), background: asset(input.background),
    accent: color(input.accent, sample.accent), blue: color(input.blue, sample.blue),
    teams: sample.teams.map((team, index) => label(input.teams?.[index], team)),
    rounds: input.rounds.map((round, index) => {
      if (!Array.isArray(round?.answers) || !round.answers.length || round.answers.length > 12) {
        throw new Error('Round ' + (index + 1) + ' must contain 1–12 answers.');
      }
      return {
        question: label(round.question, 'Untitled question'),
        mode: round.mode === 'reverse' ? 'reverse' : 'classic',
        multiplier: number(round.multiplier, 1, 99),
        answers: round.answers.map((answer, position) => ({
          text: label(answer?.text, 'Answer ' + (position + 1)),
          points: number(answer?.points, 0, 9999),
        })),
      };
    }),
  };
}

export function number(value, min, max) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, Math.trunc(parsed))) : min;
}

export function start(config, preferences = { sound: true, motion: true }) {
  return {
    config, preferences, started: false, finished: false, celebration: null, index: 0, adjustments: [0, 0],
    rounds: config.rounds.map(() => ({ revealed: [], strikes: 0, winner: null, question: false })),
  };
}

export function strikesForTeam(round, team) {
  const count = team === (round.activeTeam ?? 0) ? round.strikes : round.teamStrikes?.[team];
  return number(count ?? 0, 0, 3);
}

export function selectStrikeTeam(round, team) {
  const previous = round.activeTeam ?? 0;
  round.teamStrikes ??= [0, 0];
  round.teamStrikes[previous] = round.strikes;
  round.activeTeam = team;
  round.strikes = round.teamStrikes[team];
}

export function moveRound(session, delta) {
  const next = session.index + delta;
  if (next < 0 || next >= session.config.rounds.length) return false;
  session.index = next;
  session.started = true;
  session.finished = false;
  session.roundResult = null;
  session.celebration = null;
  return true;
}

export function bank(session, index = session.index) {
  const round = session.config.rounds[index];
  const state = session.rounds[index];
  if (round.mode === 'reverse') {
    return state.question ? round.answers.reduce((sum, answer) => sum + answer.points, 0) * round.multiplier : 0;
  }
  return state.revealed.reduce((sum, slot) => sum + (round.answers[slot]?.points ?? 0), 0) * round.multiplier;
}

export function scores(session) {
  const result = [...session.adjustments];
  session.rounds.forEach(({ winner, awardedPoints }, index) => {
    if (winner === 0 || winner === 1) result[winner] += Number.isFinite(awardedPoints) ? awardedPoints : bank(session, index);
  });
  return result;
}


// Send only the current audience view. Keep hidden answers and future rounds on the laptop.
export function publicBoard(session) {
  const { config, index } = session;
  const { title, teams, accent, blue, logo, background } = config;
  const round = config.rounds[index];
  const state = session.rounds[index];
  const reverse = round.mode === 'reverse';
  const visibleRound = {
    ...round, question: reverse && !state.question ? '' : round.question,
    answers: round.answers.map((answer, i) => reverse || state.revealed.includes(i) ? answer : { text: '', points: 0 }),
  };
  return {
    config: { title, teams, accent, blue, logo, background, rounds: [visibleRound] },
    roundResult: session.roundResult ?? null,
    started: session.started !== false, finished: !!session.finished, celebration: session.celebration ?? null,
    index: 0, roundNumber: index + 1, rounds: [{ ...state, teamStrikes: [strikesForTeam(state, 0), strikesForTeam(state, 1)], winner: null }],
    adjustments: scores(session), preferences: { motion: session.preferences.motion },
  };
}
