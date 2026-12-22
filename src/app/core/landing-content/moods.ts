import { headline, items, landingImage } from './model';

const [title, accent] = headline('Your event', 'moods', 'One call.', 'Any party.');

const placeholders = ['mood-kids', 'mood-wedding', 'mood-corporate'];

export const MOODS = {
  headline: title,
  headlineAccent: accent,
  moods: items('Your event', 'moods.mood', 'Event', ['title', 'text'], [
    ["Kids' party", 'A castle to bounce in, shade for the grown-ups, cold drinks for everyone.'],
    ['Wedding', 'A stretch tent, tables and chairs, decor and a staffed bar.'],
    ['Corporate day', 'Shade, seating and power for the whole team.'],
  ]).map((mood, i) => ({
    ...mood,
    image: landingImage('Your event', `moods.mood_${i + 1}`, `Event ${i + 1} picture`, `placeholders/${placeholders[i]}.svg`),
  })),
};
