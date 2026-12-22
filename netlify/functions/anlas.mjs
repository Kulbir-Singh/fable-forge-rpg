// GET /api/anlas — the NovelAI account's Anlas balance and tier, shown before paid image generations.
import { env, json, verifyUser } from '../lib/common.mjs';

const TIERS = ['Paper', 'Tablet', 'Scroll', 'Opus'];

export default async (req) => {
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  // NovelAI moved this to the image server in 2026; the old address stays as a fallback
  const ask = (host) => fetch(`https://${host}/user/subscription`, { headers: { authorization: `Bearer ${env('NOVELAI_API_KEY')}` } });
  let res = await ask('image.novelai.net');
  if (!res.ok) res = await ask('api.novelai.net');
  if (!res.ok) return json({ error: `NovelAI error ${res.status}` }, 502);
  const s = await res.json();
  const left = s.trainingStepsLeft || {};
  const anlas = Number(left.fixedTrainingStepsLeft || 0) + Number(left.purchasedTrainingSteps || 0);
  return json({
    anlas, fixed: Number(left.fixedTrainingStepsLeft || 0), purchased: Number(left.purchasedTrainingSteps || 0),
    // V5's free pictures on Opus come out of a limit that refills over about a week
    ...(Number.isFinite(Number(s.usage?.percent)) && s.usage ? { v5: { percent: Math.max(0, Math.round(Number(s.usage.percent))), over: !!s.usage.isNegative } } : {}),
    tier: TIERS[s.tier] ?? String(s.tier ?? ''), active: !!s.active,
  }, 200);
};

export const config = { path: '/api/anlas' };
