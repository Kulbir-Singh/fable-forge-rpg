// GET /api/anlas — the NovelAI account's Anlas balance and tier, shown before paid image generations.
import { env, json, verifyUser } from '../lib/common.mjs';

const TIERS = ['Paper', 'Tablet', 'Scroll', 'Opus'];

export default async (req) => {
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  const res = await fetch('https://api.novelai.net/user/subscription', {
    headers: { authorization: `Bearer ${env('NOVELAI_API_KEY')}` },
  });
  if (!res.ok) return json({ error: `NovelAI error ${res.status}` }, 502);
  const s = await res.json();
  const left = s.trainingStepsLeft || {};
  const anlas = Number(left.fixedTrainingStepsLeft || 0) + Number(left.purchasedTrainingSteps || 0);
  return json({
    anlas, fixed: Number(left.fixedTrainingStepsLeft || 0), purchased: Number(left.purchasedTrainingSteps || 0),
    tier: TIERS[s.tier] ?? String(s.tier ?? ''), active: !!s.active,
  }, 200);
};

export const config = { path: '/api/anlas' };
